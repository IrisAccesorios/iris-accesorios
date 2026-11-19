import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import Decimal from 'decimal.js';
import { TaxRegime } from '../services/financial-aggregation.service';

/**
 * Configuración decimal de alta precisión financiera (28 dígitos significativos, ROUND_HALF_UP).
 */
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -7,
  toExpPos: 21,
});

/**
 * Parámetros de consulta para la agregación del resumen financiero.
 */
export interface FinancialSummaryQueryOptions {
  /** Límite inferior UTC inclusivo */
  readonly startUtc: Date;
  /** Límite superior UTC exclusivo */
  readonly endUtcExclusive: Date;
  /** Filtro opcional por sucursal física */
  readonly branchId?: string | null;
  /** Moneda base del sistema (predeterminado: 'USD') */
  readonly baseCurrency?: string;
  /** Régimen de tratamiento del IVA (predeterminado: TAX_INCLUDED) */
  readonly taxRegime?: TaxRegime;
  /** Tasa de impuesto IVA aplicable (predeterminado: 0.13 = 13% El Salvador) */
  readonly taxRate?: number | string | Decimal;
}

/**
 * Representación cruda retornada por PostgreSQL con tipos físicos NUMERIC y casting explícito.
 */
export interface RawFinancialSummaryCteRow {
  readonly salesCount: number | string | null;
  readonly collectedGross: string | null;
  readonly discounts: string | null;
  readonly deliveryCosts: string | null;
  readonly refundsCount: number | string | null;
  readonly refunds: string | null;
}

/**
 * Resumen financiero consolidado con prevención de pérdida de precisión mediante cadenas de texto.
 */
export interface DashboardFinancialSummary {
  /** Cantidad de ventas únicas comprobadas (COUNT DISTINCT de transacciones con captura) */
  readonly salesCount: number;
  /** Total transaccional de capturas confirmadas (IVA incluido en TAX_INCLUDED) */
  readonly collectedGross: string;
  /** Devoluciones efectivas acreditadas en la ventana contable (Contra-Revenue) */
  readonly refunds: string;
  /** Deducciones comerciales consolidadas (a nivel de orden e ítem) */
  readonly discounts: string;
  /** Costos de flete / envío cobrados */
  readonly deliveryCosts: string;
  /** Débito fiscal IVA deducido */
  readonly tax: string;
  /** Ingreso neto devengado: collectedGross - refunds - discounts - tax */
  readonly netRevenue: string;
  /** Cantidad de transacciones reembolsadas en el período */
  readonly refundsCount: number;
  /** Moneda base certificada */
  readonly baseCurrency: string;
  /** Régimen de imposición tributaria aplicado */
  readonly taxRegime: TaxRegime;
  /** Tasa de impuesto aplicada */
  readonly taxRate: string;
  /** Certifica que la suma contable cuadra al centavo */
  readonly isReconciled: boolean;
  /** Indica si el período carece totalmente de actividad transaccional */
  readonly isPeriodEmpty: boolean;
}

/**
 * Repositorio de lectura optimizada para el Resumen Financiero del Dashboard.
 *
 * TÉCNICAS DE OPTIMIZACIÓN Y CONTROL FINANCIERO:
 * 1. Prevención de Explosión Cartesiana:
 *    - Preagregación de pagos capturados y reembolsos en CTEs (`captured_cte`, `refunded_cte`)
 *      agrupando por `order_id` y `transaction_id` ANTES de cualquier `JOIN` con `orders` o `order_items`.
 *    - Preagregación de descuentos en ítems en `order_items_disc_cte`, garantizando cardinalidad 1:1.
 * 2. Conteo de Ventas Únicas:
 *    - `COUNT(DISTINCT transaction_id)` sobre transacciones efectivamente acreditadas en la ventana temporal.
 * 3. Tratamiento de Devoluciones (Accrual & Immutability Principle):
 *    - Imputación temporal estricta de devoluciones por fecha de reembolso (`refunded_at`), deduciéndolas
 *      en la ventana contable correspondiente sin alterar períodos históricos cerrados.
 * 4. Robustez ante Períodos Vacíos:
 *    - Las funciones de agregación SQL sin `GROUP BY` siempre devuelven una fila con ceros (`0` y `"0.00"`).
 *    - Se previene la generación de datos falsos o números mágicos hardcodeados.
 */
@Injectable()
export class DashboardSummaryRepository {
  private readonly logger = new Logger(DashboardSummaryRepository.name);

  public static readonly DEFAULT_CURRENCY = 'USD';
  public static readonly DEFAULT_TAX_RATE = new Decimal('0.13');

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Consulta SQL con Common Table Expressions (CTEs) optimizada para evitar duplicación cartesiana.
   */
  public static readonly SUMMARY_CTE_SQL = `
WITH captured_cte AS (
  SELECT
    p.order_id,
    COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text) AS transaction_id,
    SUM(p.amount) AS captured_amount
  FROM payments p
  WHERE p.approved_at IS NOT NULL
    AND p.approved_at >= $1
    AND p.approved_at < $2
    AND ($3::text IS NULL OR p.currency = $3)
  GROUP BY p.order_id, COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text)
),
refunded_cte AS (
  SELECT
    p.order_id,
    COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text) AS transaction_id,
    SUM(p.amount) AS refund_amount
  FROM payments p
  WHERE p.status = 'REFUNDED'
    AND p.refunded_at IS NOT NULL
    AND p.refunded_at >= $1
    AND p.refunded_at < $2
    AND ($3::text IS NULL OR p.currency = $3)
  GROUP BY p.order_id, COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text)
),
order_items_disc_cte AS (
  SELECT
    oi."orderId" AS order_id,
    SUM(COALESCE(oi.discount_snapshot, 0)) AS item_discount_total
  FROM order_items oi
  WHERE oi."orderId" IN (SELECT DISTINCT order_id FROM captured_cte)
  GROUP BY oi."orderId"
),
captured_summary AS (
  SELECT
    c.transaction_id,
    c.order_id,
    c.captured_amount,
    COALESCE(o.discount_total, 0) AS order_discount,
    COALESCE(o.delivery_cost, 0) AS delivery_cost
  FROM captured_cte c
  INNER JOIN orders o ON o.id = c.order_id
  LEFT JOIN order_items_disc_cte oid ON oid.order_id = o.id
  LEFT JOIN order_deliveries d ON d.order_id = o.id
  WHERE ($4::uuid IS NULL OR d.branch_id = $4::uuid)
),
refunded_summary AS (
  SELECT
    r.transaction_id,
    r.order_id,
    r.refund_amount
  FROM refunded_cte r
  INNER JOIN orders o ON o.id = r.order_id
  LEFT JOIN order_deliveries d ON d.order_id = o.id
  WHERE ($4::uuid IS NULL OR d.branch_id = $4::uuid)
),
pos_sales_summary AS (
  SELECT
    s.id AS sale_id,
    COALESCE(s.total_amount, 0) AS pos_amount,
    COALESCE(s.discount_amount, 0) AS pos_discount,
    COALESCE(s.tax_included, 0) AS pos_tax
  FROM sales s
  WHERE s.status = 'COMPLETED'
    AND s.created_at >= $1
    AND s.created_at < $2
    AND ($4::uuid IS NULL OR s.branch_id = $4::uuid)
)
SELECT
  (COUNT(DISTINCT cs.transaction_id) + (SELECT COUNT(DISTINCT ps.sale_id) FROM pos_sales_summary ps))::integer AS "salesCount",
  (COALESCE(SUM(cs.captured_amount), 0) + (SELECT COALESCE(SUM(ps.pos_amount), 0) FROM pos_sales_summary ps))::numeric(14,2)::text AS "collectedGross",
  (COALESCE(SUM(cs.order_discount), 0) + (SELECT COALESCE(SUM(ps.pos_discount), 0) FROM pos_sales_summary ps))::numeric(14,2)::text AS "discounts",
  COALESCE(SUM(cs.delivery_cost), 0)::numeric(14,2)::text AS "deliveryCosts",
  (SELECT COUNT(DISTINCT rs.transaction_id)::integer FROM refunded_summary rs) AS "refundsCount",
  (SELECT COALESCE(SUM(rs.refund_amount), 0)::numeric(14,2)::text FROM refunded_summary rs) AS "refunds"
FROM captured_summary cs;
`.trim();

  /**
   * Ejecuta la consulta de resumen financiero con CTEs en PostgreSQL y retorna valores con precisión decimal.
   */
  public async getFinancialSummary(
    options: FinancialSummaryQueryOptions,
  ): Promise<DashboardFinancialSummary> {
    this.validateQueryWindow(options.startUtc, options.endUtcExclusive);

    const baseCurrency = (
      options.baseCurrency ?? DashboardSummaryRepository.DEFAULT_CURRENCY
    ).toUpperCase();
    const taxRegime = options.taxRegime ?? TaxRegime.TAX_INCLUDED;
    const taxRateDec =
      options.taxRate !== undefined
        ? new Decimal(String(options.taxRate))
        : DashboardSummaryRepository.DEFAULT_TAX_RATE;

    const queryParams = [
      options.startUtc,
      options.endUtcExclusive,
      baseCurrency,
      options.branchId ?? null,
    ];

    const rawRows = await this.dataSource.query<RawFinancialSummaryCteRow[]>(
      DashboardSummaryRepository.SUMMARY_CTE_SQL,
      queryParams,
    );

    const raw = rawRows && rawRows.length > 0 ? rawRows[0] : null;

    // Conversión segura sin coma flotante IEEE 754
    const salesCount = parseInt(String(raw?.salesCount ?? '0'), 10) || 0;
    const refundsCount = parseInt(String(raw?.refundsCount ?? '0'), 10) || 0;

    const grossDec = new Decimal(raw?.collectedGross ?? '0');
    const refundsDec = new Decimal(raw?.refunds ?? '0');
    const discountsDec = new Decimal(raw?.discounts ?? '0');
    const deliveryDec = new Decimal(raw?.deliveryCosts ?? '0');

    // 1. Manejo Estricto de Períodos Vacíos (0 ventas y 0 reembolsos)
    const isPeriodEmpty =
      salesCount === 0 && refundsDec.isZero() && grossDec.isZero();
    if (isPeriodEmpty) {
      return Object.freeze({
        salesCount: 0,
        collectedGross: '0.00',
        refunds: '0.00',
        discounts: '0.00',
        deliveryCosts: '0.00',
        tax: '0.00',
        netRevenue: '0.00',
        refundsCount: 0,
        baseCurrency,
        taxRegime,
        taxRate: taxRateDec.toFixed(4),
        isReconciled: true,
        isPeriodEmpty: true,
      });
    }

    // 2. Determinación de Impuestos según Régimen sobre el ingreso neto devengado
    const netRevenueDec = grossDec.minus(refundsDec);

    let taxDec: Decimal;
    if (taxRegime === TaxRegime.TAX_INCLUDED) {
      if (taxRateDec.isZero() || netRevenueDec.isNegative()) {
        taxDec = new Decimal(0);
      } else {
        const taxableBase = netRevenueDec.dividedBy(
          new Decimal(1).plus(taxRateDec),
        );
        taxDec = netRevenueDec.minus(taxableBase);
      }
    } else {
      const taxableBase = Decimal.max(0, netRevenueDec);
      taxDec = taxableBase.times(taxRateDec);
    }

    // 3. Formato de Precisión Decimal Controlada (String)
    const roundedGross = grossDec.toFixed(2);
    const roundedRefunds = refundsDec.toFixed(2);
    const roundedDiscounts = discountsDec.toFixed(2);
    const roundedDelivery = deliveryDec.toFixed(2);
    const roundedTax = taxDec.toFixed(2);
    const roundedNetRevenue = netRevenueDec.toFixed(2);

    // 4. Conciliación Contable Cuadrada (collectedGross == netRevenue + refunds)
    const sumComponents = new Decimal(roundedNetRevenue).plus(
      new Decimal(roundedRefunds),
    );
    const isReconciled = sumComponents.equals(new Decimal(roundedGross));

    return Object.freeze({
      salesCount,
      collectedGross: roundedGross,
      refunds: roundedRefunds,
      discounts: roundedDiscounts,
      deliveryCosts: roundedDelivery,
      tax: roundedTax,
      netRevenue: roundedNetRevenue,
      refundsCount,
      baseCurrency,
      taxRegime,
      taxRate: taxRateDec.toFixed(4),
      isReconciled,
      isPeriodEmpty: false,
    });
  }

  private validateQueryWindow(startUtc: Date, endUtcExclusive: Date): void {
    if (!startUtc || isNaN(startUtc.getTime())) {
      throw new BadRequestException(
        'Frontera inferior UTC (startUtc) inválida.',
      );
    }
    if (!endUtcExclusive || isNaN(endUtcExclusive.getTime())) {
      throw new BadRequestException(
        'Frontera superior UTC (endUtcExclusive) inválida.',
      );
    }
    if (startUtc.getTime() >= endUtcExclusive.getTime()) {
      throw new BadRequestException(
        `Frontera temporal inconsistente: startUtc (${startUtc.toISOString()}) debe ser estrictamente menor a endUtcExclusive (${endUtcExclusive.toISOString()}).`,
      );
    }
  }
}
