import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import Decimal from 'decimal.js';

/**
 * Configuración decimal de alta precisión financiera (28 dígitos, ROUND_HALF_UP).
 */
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -7,
  toExpPos: 21,
});

/**
 * Opciones de consulta para la agregación de retención y fidelización de clientes.
 */
export interface CustomerRetentionQueryOptions {
  /** Límite inferior UTC inclusivo */
  readonly startUtc: Date;
  /** Límite superior UTC exclusivo */
  readonly endUtcExclusive: Date;
  /** Filtro opcional por sucursal física (UUID) */
  readonly branchId?: string | null;
}

/**
 * Representación cruda retornada por la consulta CTE en PostgreSQL.
 */
export interface RawCustomerRetentionCteRow {
  readonly unique_purchase_customers: number | string | null;
  readonly repeat_customers: number | string | null;
  readonly total_identified_customers: number | string | null;
  readonly anonymous_orders_count: number | string | null;
  readonly anonymous_revenue: string | null;
  readonly total_orders_count: number | string | null;
  readonly total_revenue: string | null;
}

/**
 * Métricas de ventas no identificadas / compras de usuarios invitados.
 */
export interface AnonymousSalesRetentionMetrics {
  /** Cantidad de órdenes concretadas por usuarios invitados / sin registro */
  readonly orderCount: number;
  /** Monto monetario recaudado de ventas anónimas */
  readonly totalRevenue: string;
  /** Participación porcentual de órdenes anónimas sobre el total del período (0.00 a 100.00 o null) */
  readonly percentageOfTotalOrders: number | null;
  /** Participación porcentual de ingresos anónimos sobre el total del período (0.00 a 100.00 o null) */
  readonly percentageOfTotalRevenue: number | null;
  /** Formato de cadena legible (ej. "15.20%" o "0.00%") */
  readonly percentageOfTotalOrdersFormatted: string;
  readonly percentageOfTotalRevenueFormatted: string;
}

/**
 * Resultado consolidado del cálculo de retención y fidelización de clientes.
 */
export interface CustomerRetentionAggregateResult {
  /** Cantidad de clientes con exactamente 1 compra completada histórica acumulada (US-52) */
  readonly uniquePurchaseCustomers: number;
  /** Cantidad de clientes con 2 o más compras completadas históricas acumuladas (US-52) */
  readonly repeatCustomers: number;
  /** Total de clientes registrados únicos que realizaron compras netas en el período */
  readonly totalIdentifiedCustomers: number;
  /** Tasa de clientes de compra única (uniquePurchaseCustomers / totalIdentifiedCustomers * 100) */
  readonly uniquePurchaseRate: number | null;
  /** Tasa de clientes recurrentes (repeatCustomers / totalIdentifiedCustomers * 100) */
  readonly repeatCustomerRate: number | null;
  /** Tasa de clientes de compra única formateada (ej. "64.53%" o "0.00%") */
  readonly uniquePurchaseRateFormatted: string;
  /** Tasa de retención/recurrencia formateada (ej. "35.47%" o "0.00%") */
  readonly repeatCustomerRateFormatted: string;
  /** Métricas de ventas anónimas e invitados excluidos de la cohorte */
  readonly anonymousSales: AnonymousSalesRetentionMetrics;
  /** Totales consolidados de la ventana analizada */
  readonly periodTotals: {
    readonly totalOrdersCount: number;
    readonly totalRevenue: string;
  };
  /** Indica si en el período no hubo actividad de clientes identificados */
  readonly isPeriodEmpty: boolean;
}

/**
 * Repositorio de lectura de alto rendimiento para Analítica de Retención de Clientes.
 *
 * ARQUITECTURA DE RENDIMIENTO POSTGRESQL & PREVENCIÓN CARTESIANA:
 * 1. Agrupación Exclusiva por Identidad Estable (`customerId`):
 *    - La cohorte de fidelización excluye categóricamente registros donde `customerId IS NULL`.
 *    - Se previene la inclusión de usuarios anónimos en el denominador de lealtad.
 *
 * 2. Deduplicación de Transacciones y Capturas de Pago:
 *    - Preagregación en `period_captures_cte` agrupando por `(p.order_id, transaction_id)`,
 *      garantizando que múltiples reintentos o webhooks de pasarelas no dupliquen órdenes.
 *    - Cero JOINs a `order_items`: se evita de raíz la explosión cartesiana por renglones.
 *
 * 3. Resta de Reembolsos Efectivos (Accounting & Net Transactions Policy):
 *    - Imputación de reembolsos acreditados en la ventana contable (`status = 'REFUNDED'`),
 *      restando transacciones revertidas para considerar solo compras netas devengadas.
 *
 * 4. Optimización de Índices Compuestos Recomendados:
 *    - `payments(approved_at, status) WHERE status = 'APPROVED'` -> Index Scan para filtro temporal rápido.
 *    - `payments(refunded_at, status) WHERE status = 'REFUNDED'` -> Index Scan para reembolsos del período.
 *    - `orders(customer_id, created_at)` o `(customer_id)` -> Index Scan para agrupación de cohorte.
 *    - `order_deliveries(order_id, branch_id)` -> Index Scan para partición por sucursal.
 *
 * 5. Robustez Matemática ante Denominador Cero:
 *    - Empleo de `Decimal.js` con redondeo ROUND_HALF_UP.
 *    - Si `totalIdentifiedCustomers === 0`, retorna tasas controladas `null` y cadenas `"0.00%"`,
 *      eliminando cualquier posibilidad de excepciones por división entre cero o valores `NaN`.
 */
@Injectable()
export class CustomerRetentionRepository {
  private readonly logger = new Logger(CustomerRetentionRepository.name);

  /** Límite de seguridad anti-denegación de servicio (366 días máximo por consulta) */
  public static readonly MAX_CUSTOM_DAYS_ALLOWED = 366;

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Consulta SQL canónica optimizada con Common Table Expressions (CTEs).
   *
   * Parámetros posicionales:
   * $1: startUtc (timestamptz)
   * $2: endUtcExclusive (timestamptz)
   * $3: branchId (uuid | null)
   */
  public static readonly RETENTION_AGGREGATION_SQL = `
WITH period_captures AS (
  -- 1. Capturas bancarias aprobadas en la ventana contable (evita duplicación de pagos)
  SELECT
    p.order_id,
    MIN(p.approved_at) AS paid_at,
    COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text) AS transaction_id,
    SUM(p.amount) AS captured_amount
  FROM payments p
  WHERE p.status = 'APPROVED'
    AND p.approved_at IS NOT NULL
    AND p.approved_at >= $1
    AND p.approved_at < $2
  GROUP BY p.order_id, COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text)
),
period_refunds AS (
  -- 2. Reembolsos efectivos acreditados en la ventana temporal contable
  SELECT
    p.order_id,
    COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text) AS transaction_id,
    SUM(p.amount) AS refund_amount
  FROM payments p
  WHERE p.status = 'REFUNDED'
    AND p.refunded_at IS NOT NULL
    AND p.refunded_at >= $1
    AND p.refunded_at < $2
  GROUP BY p.order_id, COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text)
),
period_orders AS (
  -- 3. Transacciones de órdenes válidas (excluyendo canceladas) en la ventana
  SELECT
    o.id AS order_id,
    o.customer_id,
    o.total_amount,
    pc.paid_at,
    CASE WHEN o.customer_id IS NULL THEN 1 ELSE 0 END AS is_anonymous,
    CASE WHEN pr.order_id IS NOT NULL THEN 1 ELSE 0 END AS is_refunded
  FROM period_captures pc
  INNER JOIN orders o ON o.id = pc.order_id
  LEFT JOIN period_refunds pr ON pr.order_id = o.id
  LEFT JOIN order_deliveries d ON d.order_id = o.id
  WHERE o.status != 'CANCELLED'
    AND ($3::uuid IS NULL OR d.branch_id = $3::uuid)
),
customer_net_activity AS (
  -- 4. Agrupación exclusiva por customer_id estable deduciendo transacciones reembolsadas
  SELECT
    po.customer_id,
    c.total_orders AS lifetime_orders,
    COUNT(CASE WHEN po.is_refunded = 0 THEN 1 END) AS net_period_transactions
  FROM period_orders po
  INNER JOIN customers c ON c.id = po.customer_id
  WHERE po.is_anonymous = 0
  GROUP BY po.customer_id, c.total_orders
  -- Solo se retienen en la cohorte activa clientes con al menos 1 transacción neta efectiva
  HAVING COUNT(CASE WHEN po.is_refunded = 0 THEN 1 END) > 0
),
cohort_loyalty_summary AS (
  -- 5. Segmentación de lealtad bajo semántica canónica US-52
  SELECT
    COALESCE(COUNT(CASE WHEN cna.lifetime_orders = 1 THEN 1 END), 0)::integer AS unique_purchase_customers,
    COALESCE(COUNT(CASE WHEN cna.lifetime_orders >= 2 THEN 1 END), 0)::integer AS repeat_customers,
    COALESCE(COUNT(cna.customer_id), 0)::integer AS total_identified_customers
  FROM customer_net_activity cna
),
anonymous_sales_summary AS (
  -- 6. Agregación de ventas anónimas e invitados excluidos de la cohorte
  SELECT
    COALESCE(COUNT(CASE WHEN po.is_refunded = 0 THEN 1 END), 0)::integer AS anonymous_orders_count,
    COALESCE(SUM(CASE WHEN po.is_refunded = 0 THEN po.total_amount ELSE 0 END), 0)::numeric(14,2) AS anonymous_revenue
  FROM period_orders po
  WHERE po.is_anonymous = 1
),
period_totals_summary AS (
  -- 7. Totales consolidados de la ventana analizada
  SELECT
    COALESCE(COUNT(CASE WHEN po.is_refunded = 0 THEN 1 END), 0)::integer AS total_orders_count,
    COALESCE(SUM(CASE WHEN po.is_refunded = 0 THEN po.total_amount ELSE 0 END), 0)::numeric(14,2) AS total_revenue
  FROM period_orders po
)
SELECT
  cls.unique_purchase_customers,
  cls.repeat_customers,
  cls.total_identified_customers,
  ass.anonymous_orders_count,
  ass.anonymous_revenue::text,
  pts.total_orders_count,
  pts.total_revenue::text
FROM cohort_loyalty_summary cls
CROSS JOIN anonymous_sales_summary ass
CROSS JOIN period_totals_summary pts;
`.trim();

  /**
   * Ejecuta la consulta de retención de clientes con optimizaciones SQL de PostgreSQL
   * y cálculo aritmético de alta precisión financiera.
   */
  public async getCustomerRetention(
    options: CustomerRetentionQueryOptions,
  ): Promise<CustomerRetentionAggregateResult> {
    this.assertValidTimeRange(options.startUtc, options.endUtcExclusive);

    const queryParams = [
      options.startUtc,
      options.endUtcExclusive,
      options.branchId ?? null,
    ];

    const rawRows = await this.dataSource.query<RawCustomerRetentionCteRow[]>(
      CustomerRetentionRepository.RETENTION_AGGREGATION_SQL,
      queryParams,
    );

    const raw = rawRows && rawRows.length > 0 ? rawRows[0] : null;

    // Conteo y montos crudos con protección anti-NaN
    const uniqueCustomers =
      parseInt(String(raw?.unique_purchase_customers ?? '0'), 10) || 0;
    const repeatCustomers =
      parseInt(String(raw?.repeat_customers ?? '0'), 10) || 0;
    const totalIdentified =
      parseInt(String(raw?.total_identified_customers ?? '0'), 10) || 0;

    const anonOrdersCount =
      parseInt(String(raw?.anonymous_orders_count ?? '0'), 10) || 0;
    const anonRevenueDec = new Decimal(raw?.anonymous_revenue ?? '0');

    const totalOrdersCount =
      parseInt(String(raw?.total_orders_count ?? '0'), 10) || 0;
    const totalRevenueDec = new Decimal(raw?.total_revenue ?? '0');

    // Validación de Denominador Cero para Clientes Identificados
    const isPeriodEmpty = totalIdentified === 0;

    let uniquePurchaseRate: number | null = null;
    let repeatCustomerRate: number | null = null;
    let uniquePurchaseRateFormatted = '0.00%';
    let repeatCustomerRateFormatted = '0.00%';

    if (!isPeriodEmpty) {
      const totalIdentifiedDec = new Decimal(totalIdentified);

      const uniqueRateDec = new Decimal(uniqueCustomers)
        .dividedBy(totalIdentifiedDec)
        .times(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

      const repeatRateDec = new Decimal(repeatCustomers)
        .dividedBy(totalIdentifiedDec)
        .times(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

      uniquePurchaseRate = uniqueRateDec.toNumber();
      repeatCustomerRate = repeatRateDec.toNumber();
      uniquePurchaseRateFormatted = `${uniqueRateDec.toFixed(2)}%`;
      repeatCustomerRateFormatted = `${repeatRateDec.toFixed(2)}%`;
    }

    // Validación de Denominador Cero para Ventas Anónimas / Totales de Órdenes
    let anonOrdersPct: number | null = null;
    let anonRevenuePct: number | null = null;
    let anonOrdersPctFormatted = '0.00%';
    let anonRevenuePctFormatted = '0.00%';

    if (totalOrdersCount > 0) {
      const ordersPctDec = new Decimal(anonOrdersCount)
        .dividedBy(new Decimal(totalOrdersCount))
        .times(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

      anonOrdersPct = ordersPctDec.toNumber();
      anonOrdersPctFormatted = `${ordersPctDec.toFixed(2)}%`;
    }

    if (!totalRevenueDec.isZero()) {
      const revenuePctDec = anonRevenueDec
        .dividedBy(totalRevenueDec)
        .times(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

      anonRevenuePct = revenuePctDec.toNumber();
      anonRevenuePctFormatted = `${revenuePctDec.toFixed(2)}%`;
    }

    return Object.freeze({
      uniquePurchaseCustomers: uniqueCustomers,
      repeatCustomers,
      totalIdentifiedCustomers: totalIdentified,
      uniquePurchaseRate,
      repeatCustomerRate,
      uniquePurchaseRateFormatted,
      repeatCustomerRateFormatted,
      anonymousSales: Object.freeze({
        orderCount: anonOrdersCount,
        totalRevenue: anonRevenueDec.toFixed(2),
        percentageOfTotalOrders: anonOrdersPct,
        percentageOfTotalRevenue: anonRevenuePct,
        percentageOfTotalOrdersFormatted: anonOrdersPctFormatted,
        percentageOfTotalRevenueFormatted: anonRevenuePctFormatted,
      }),
      periodTotals: Object.freeze({
        totalOrdersCount,
        totalRevenue: totalRevenueDec.toFixed(2),
      }),
      isPeriodEmpty,
    });
  }

  /**
   * Valida la coherencia de la ventana de tiempo y previene ataques de denegación de servicio (Anti-DoS).
   */
  private assertValidTimeRange(startUtc: Date, endUtcExclusive: Date): void {
    if (
      !startUtc ||
      !endUtcExclusive ||
      isNaN(startUtc.getTime()) ||
      isNaN(endUtcExclusive.getTime())
    ) {
      throw new BadRequestException(
        'Las marcas de tiempo startUtc y endUtcExclusive deben ser fechas UTC válidas.',
      );
    }

    if (startUtc.getTime() >= endUtcExclusive.getTime()) {
      throw new BadRequestException(
        `Rango de fechas temporal inválido: startUtc (${startUtc.toISOString()}) debe ser anterior a endUtcExclusive (${endUtcExclusive.toISOString()}).`,
      );
    }

    const diffMs = endUtcExclusive.getTime() - startUtc.getTime();
    const diffDays = diffMs / (1000 * 60 * 60 * 24);

    if (diffDays > CustomerRetentionRepository.MAX_CUSTOM_DAYS_ALLOWED) {
      throw new BadRequestException(
        `El rango solicitado de ${Math.ceil(diffDays)} días excede el límite máximo permitido de ${CustomerRetentionRepository.MAX_CUSTOM_DAYS_ALLOWED} días para resguardar el rendimiento de la base de datos.`,
      );
    }
  }
}
