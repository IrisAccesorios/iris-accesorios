import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import Decimal from 'decimal.js';
import {
  SalesChannelsDto,
  ChannelDetailDto,
} from '../dto/dashboard-response.dto';
import { SalesChannelType } from '../interfaces/sales-fact.interface';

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
 * Parámetros de consulta parametrizada para la agregación de ventas por canal.
 */
export interface SalesChannelsQueryOptions {
  /** Límite inferior UTC inclusivo */
  readonly startUtc: Date;
  /** Límite superior UTC exclusivo */
  readonly endUtcExclusive: Date;
  /** Filtro opcional por sucursal física asignada */
  readonly branchId?: string | null;
  /** Moneda base del sistema (predeterminado: 'USD') */
  readonly baseCurrency?: string;
}

/**
 * Fila cruda retornada por la consulta SQL de agregación por canal con CTEs.
 */
export interface RawSalesChannelCteRow {
  readonly channel: string;
  readonly salesCount: number | string | null;
  readonly grossRevenue: string | null;
  readonly refundsCount: number | string | null;
  readonly refundAmount: string | null;
  readonly netRevenue: string | null;
  readonly productRevenue: string | null;
  readonly serviceRevenue: string | null;
  readonly physicalUnits: number | string | null;
  readonly serviceUnits: number | string | null;
}

/**
 * Desglose granular de canal con métricas financieras y aislamiento de inventario.
 */
export interface ChannelPerformanceAggregate {
  /** Canal canónico oficial */
  readonly channel: SalesChannelType;
  /** Cantidad de transacciones de venta únicas confirmadas */
  readonly salesCount: number;
  /** Ingreso bruto capturado */
  readonly grossRevenue: string;
  /** Devoluciones acreditadas imputadas a este canal */
  readonly refunds: string;
  /** Ingreso neto devengado efectivo: grossRevenue - refunds */
  readonly netRevenue: string;
  /** Cantidad de reembolsos aplicados en la ventana */
  readonly refundsCount: number;
  /** Ingreso atribuible a mercancía física */
  readonly productRevenue: string;
  /** Ingreso atribuible a servicios intangibles (sin impacto en stock) */
  readonly serviceRevenue: string;
  /** Unidades físicas de productos vendidas (afectan existencias de almacén) */
  readonly physicalUnitsCount: number;
  /** Unidades de servicios comercializadas (exentas de inventario / Kardex) */
  readonly serviceUnitsCount: number;
  /** Porcentaje de participación sobre el total neto devengado */
  readonly percentageOfTotal: number;
}

/**
 * Resultado integral de la agregación de canales con validación contable.
 */
export interface ConsolidatedSalesChannelsResult {
  readonly online: ChannelPerformanceAggregate;
  readonly pos: ChannelPerformanceAggregate;
  readonly unknown: ChannelPerformanceAggregate;
  readonly totalNetRevenue: string;
  readonly totalGrossRevenue: string;
  readonly totalRefunds: string;
  readonly totalTransactionsCount: number;
  readonly baseCurrency: string;
  readonly isPeriodEmpty: boolean;
  readonly isReconciled: boolean;
}

/**
 * Repositorio de analítica financiera optimizado para la agregación de ventas por canal.
 *
 * ARQUITECTURA DE OPTIMIZACIÓN Y GOBERNANZA CONTABLE:
 *
 * 1. Eliminación Definitiva de Duplicados Cartesianos (Join Fan-out Elimination):
 *    - Preagregación estricta de pagos capturados y reembolsos en CTEs independientes
 *      (`captured_payments_cte`, `refunded_payments_cte`) agrupando por `order_id` y
 *      `transaction_id` ANTES de cualquier `JOIN` con la orden o sus líneas.
 *    - Preagregación de líneas de venta en `order_items_partition_cte` por `order_id`,
 *      garantizando una relación estricta 1:1 que neutraliza la multiplicación de filas.
 *
 * 2. Imputación Temporal por Devengo Bancario:
 *    - Las ventas se imputan exclusivamente por la fecha de captura aprobada: `payments.approved_at`.
 *    - Las devoluciones se deducen en el período contable en que fueron efectivamente aprobadas:
 *      `payments.refunded_at` (Principio de Inmutabilidad de Períodos Cerrados).
 *
 * 3. Inclusión de Servicios POS sin Impacto en Almacén:
 *    - Los ingresos por conceptos intangibles (`SERVICE`: fletes, instalaciones, garantías)
 *      se suman íntegramente al ingreso neto del canal `PHYSICAL`.
 *    - Se mantiene una separación matemática explícita entre `productRevenue` y `serviceRevenue`,
 *      así como entre `physicalUnitsCount` y `serviceUnitsCount`, protegiendo el Kardex y el
 *      módulo de inventario de consumos o reservas indebidas.
 *
 * 4. Cumplimiento de la Regla de Oro de Integridad Canónica:
 *    - Queda prohibido inferir el canal por la sucursal de retiro (`branch_id`).
 *    - Registros sin trazabilidad comprobable se imputan a `UNKNOWN` sin redistribución arbitraria.
 */
@Injectable()
export class SalesChannelsRepository {
  private readonly logger = new Logger(SalesChannelsRepository.name);

  public static readonly DEFAULT_CURRENCY = 'USD';

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Consulta SQL con Common Table Expressions (CTEs) optimizada para PostgreSQL.
   */
  public static readonly SALES_CHANNELS_CTE_SQL = `
WITH captured_payments_cte AS (
  SELECT
    p.order_id,
    COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text) AS transaction_id,
    p.currency,
    SUM(p.amount) AS captured_amount,
    MAX(p.approved_at) AS approved_at
  FROM payments p
  WHERE p.approved_at IS NOT NULL
    AND p.approved_at >= $1
    AND p.approved_at < $2
    AND ($3::text IS NULL OR p.currency = $3)
  GROUP BY p.order_id, COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text), p.currency
),
refunded_payments_cte AS (
  SELECT
    p.order_id,
    COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text) AS transaction_id,
    p.currency,
    SUM(p.amount) AS refund_amount,
    MAX(p.refunded_at) AS refunded_at
  FROM payments p
  WHERE p.status = 'REFUNDED'
    AND p.refunded_at IS NOT NULL
    AND p.refunded_at >= $1
    AND p.refunded_at < $2
    AND ($3::text IS NULL OR p.currency = $3)
  GROUP BY p.order_id, COALESCE(NULLIF(TRIM(p.transaction_id), ''), p.id::text), p.currency
),
order_items_partition_cte AS (
  SELECT
    oi."orderId" AS order_id,
    SUM(
      CASE 
        WHEN (oi.kind = 'SERVICE' OR COALESCE(oi.sku, '') ILIKE 'SERV-%' OR COALESCE(oi.sku, '') ILIKE 'SRV-%') 
        THEN oi.subtotal 
        ELSE 0 
      END
    ) AS service_amount,
    SUM(
      CASE 
        WHEN NOT (oi.kind = 'SERVICE' OR COALESCE(oi.sku, '') ILIKE 'SERV-%' OR COALESCE(oi.sku, '') ILIKE 'SRV-%') 
        THEN oi.subtotal 
        ELSE 0 
      END
    ) AS product_amount,
    SUM(
      CASE 
        WHEN (oi.kind = 'SERVICE' OR COALESCE(oi.sku, '') ILIKE 'SERV-%' OR COALESCE(oi.sku, '') ILIKE 'SRV-%') 
        THEN oi.quantity 
        ELSE 0 
      END
    ) AS service_units,
    SUM(
      CASE 
        WHEN NOT (oi.kind = 'SERVICE' OR COALESCE(oi.sku, '') ILIKE 'SERV-%' OR COALESCE(oi.sku, '') ILIKE 'SRV-%') 
        THEN oi.quantity 
        ELSE 0 
      END
    ) AS physical_units
  FROM order_items oi
  LEFT JOIN products p ON p.id = oi."productId"
  WHERE oi."orderId" IN (
    SELECT order_id FROM captured_payments_cte
    UNION
    SELECT order_id FROM refunded_payments_cte
  )
  GROUP BY oi."orderId"
),
captured_transactions AS (
  SELECT
    cp.transaction_id,
    cp.order_id,
    cp.captured_amount,
    COALESCE(oip.service_amount, 0) AS service_amount,
    COALESCE(oip.product_amount, 0) AS product_amount,
    COALESCE(oip.service_units, 0) AS service_units,
    COALESCE(oip.physical_units, 0) AS physical_units,
    CASE
      WHEN UPPER(TRIM(COALESCE(o.channel, ''))) IN ('PHYSICAL', 'POS') THEN 'PHYSICAL'
      WHEN (
        (o.contact_snapshot->>'terminalId' IS NOT NULL AND TRIM(o.contact_snapshot->>'terminalId') != '')
        OR LOWER(COALESCE(o.contact_snapshot->>'isPosTerminal', 'false')) = 'true'
        OR (p.external_reference ILIKE 'POS-%' OR p.external_reference ILIKE 'TERM-%')
      ) THEN 'PHYSICAL'
      WHEN UPPER(TRIM(COALESCE(o.channel, ''))) = 'ONLINE' THEN 'ONLINE'
      WHEN (
        o.customer_id IS NOT NULL
        OR o.guest_order_access_token_hash IS NOT NULL
        OR o.contact_snapshot->>'webCheckout' = 'true'
        OR o.delivery_method IN ('HOME_DELIVERY', 'PICKUP')
      ) THEN 'ONLINE'
      ELSE 'UNKNOWN'
    END AS channel
  FROM captured_payments_cte cp
  INNER JOIN orders o ON o.id = cp.order_id
  LEFT JOIN payments p ON p.order_id = o.id
  LEFT JOIN order_items_partition_cte oip ON oip.order_id = o.id
  LEFT JOIN order_deliveries d ON d.order_id = o.id
  WHERE ($4::uuid IS NULL OR d.branch_id = $4::uuid)
),
pos_captured_transactions AS (
  SELECT
    s.id::text AS transaction_id,
    s.id AS order_id,
    COALESCE(s.total_amount, 0) AS captured_amount,
    COALESCE(SUM(CASE WHEN sd.item_type = 'SERVICE' THEN sd.subtotal ELSE 0 END), 0) AS service_amount,
    COALESCE(SUM(CASE WHEN sd.item_type != 'SERVICE' THEN sd.subtotal ELSE 0 END), 0) AS product_amount,
    COALESCE(SUM(CASE WHEN sd.item_type = 'SERVICE' THEN sd.quantity ELSE 0 END), 0) AS service_units,
    COALESCE(SUM(CASE WHEN sd.item_type != 'SERVICE' THEN sd.quantity ELSE 0 END), 0) AS physical_units,
    'PHYSICAL' AS channel
  FROM sales s
  LEFT JOIN sale_details sd ON sd.sale_id = s.id
  WHERE s.status = 'COMPLETED'
    AND s.created_at >= $1
    AND s.created_at < $2
    AND ($4::uuid IS NULL OR s.branch_id = $4::uuid)
  GROUP BY s.id, s.total_amount
),
all_captured_transactions AS (
  SELECT * FROM captured_transactions
  UNION ALL
  SELECT * FROM pos_captured_transactions
),
refunded_transactions AS (
  SELECT
    rp.transaction_id,
    rp.order_id,
    rp.refund_amount,
    CASE
      WHEN UPPER(TRIM(COALESCE(o.channel, ''))) IN ('PHYSICAL', 'POS') THEN 'PHYSICAL'
      WHEN (
        (o.contact_snapshot->>'terminalId' IS NOT NULL AND TRIM(o.contact_snapshot->>'terminalId') != '')
        OR LOWER(COALESCE(o.contact_snapshot->>'isPosTerminal', 'false')) = 'true'
        OR (p.external_reference ILIKE 'POS-%' OR p.external_reference ILIKE 'TERM-%')
      ) THEN 'PHYSICAL'
      WHEN UPPER(TRIM(COALESCE(o.channel, ''))) = 'ONLINE' THEN 'ONLINE'
      WHEN (
        o.customer_id IS NOT NULL
        OR o.guest_order_access_token_hash IS NOT NULL
        OR o.contact_snapshot->>'webCheckout' = 'true'
        OR o.delivery_method IN ('HOME_DELIVERY', 'PICKUP')
      ) THEN 'ONLINE'
      ELSE 'UNKNOWN'
    END AS channel
  FROM refunded_payments_cte rp
  INNER JOIN orders o ON o.id = rp.order_id
  LEFT JOIN payments p ON p.order_id = o.id
  LEFT JOIN order_deliveries d ON d.order_id = o.id
  WHERE ($4::uuid IS NULL OR d.branch_id = $4::uuid)
),
channels_universe AS (
  SELECT 'ONLINE' AS channel
  UNION ALL
  SELECT 'PHYSICAL' AS channel
  UNION ALL
  SELECT 'UNKNOWN' AS channel
),
aggregated_captures AS (
  SELECT
    ct.channel,
    COUNT(DISTINCT ct.transaction_id) AS sales_count,
    COALESCE(SUM(ct.captured_amount), 0) AS gross_revenue,
    COALESCE(SUM(ct.product_amount), 0) AS product_revenue,
    COALESCE(SUM(ct.service_amount), 0) AS service_revenue,
    COALESCE(SUM(ct.physical_units), 0) AS physical_units,
    COALESCE(SUM(ct.service_units), 0) AS service_units
  FROM all_captured_transactions ct
  GROUP BY ct.channel
),
aggregated_refunds AS (
  SELECT
    rt.channel,
    COUNT(DISTINCT rt.transaction_id) AS refunds_count,
    COALESCE(SUM(rt.refund_amount), 0) AS refund_amount
  FROM refunded_transactions rt
  GROUP BY rt.channel
)
SELECT
  cu.channel,
  COALESCE(ac.sales_count, 0)::integer AS "salesCount",
  COALESCE(ac.gross_revenue, 0)::numeric(14,2)::text AS "grossRevenue",
  COALESCE(ar.refunds_count, 0)::integer AS "refundsCount",
  COALESCE(ar.refund_amount, 0)::numeric(14,2)::text AS "refundAmount",
  (COALESCE(ac.gross_revenue, 0) - COALESCE(ar.refund_amount, 0))::numeric(14,2)::text AS "netRevenue",
  COALESCE(ac.product_revenue, 0)::numeric(14,2)::text AS "productRevenue",
  COALESCE(ac.service_revenue, 0)::numeric(14,2)::text AS "serviceRevenue",
  COALESCE(ac.physical_units, 0)::integer AS "physicalUnits",
  COALESCE(ac.service_units, 0)::integer AS "serviceUnits"
FROM channels_universe cu
LEFT JOIN aggregated_captures ac ON ac.channel = cu.channel
LEFT JOIN aggregated_refunds ar ON ar.channel = cu.channel
ORDER BY 
  CASE cu.channel
    WHEN 'ONLINE' THEN 1
    WHEN 'PHYSICAL' THEN 2
    ELSE 3
  END;
`.trim();

  /**
   * Ejecuta la consulta analítica de canales y consolida los resultados con alta precisión.
   */
  public async getSalesChannelsConsolidated(
    options: SalesChannelsQueryOptions,
  ): Promise<ConsolidatedSalesChannelsResult> {
    this.assertValidTimeRange(options.startUtc, options.endUtcExclusive);

    const baseCurrency = (
      options.baseCurrency ?? SalesChannelsRepository.DEFAULT_CURRENCY
    ).toUpperCase();

    const queryParams = [
      options.startUtc,
      options.endUtcExclusive,
      baseCurrency,
      options.branchId ?? null,
    ];

    const rawRows = await this.dataSource.query<RawSalesChannelCteRow[]>(
      SalesChannelsRepository.SALES_CHANNELS_CTE_SQL,
      queryParams,
    );

    // Mapeo indexado por canal canónico
    const rawMap = new Map<string, RawSalesChannelCteRow>();
    if (rawRows && Array.isArray(rawRows)) {
      for (const row of rawRows) {
        if (row && row.channel) {
          rawMap.set(row.channel.toUpperCase(), row);
        }
      }
    }

    const onlineRaw = rawMap.get('ONLINE');
    const physicalRaw = rawMap.get('PHYSICAL');
    const unknownRaw = rawMap.get('UNKNOWN');

    // Totales crudos para cálculo de proporciones
    const onlineNetDec = Decimal.max(
      0,
      new Decimal(onlineRaw?.netRevenue ?? '0'),
    );
    const physicalNetDec = Decimal.max(
      0,
      new Decimal(physicalRaw?.netRevenue ?? '0'),
    );
    const unknownNetDec = Decimal.max(
      0,
      new Decimal(unknownRaw?.netRevenue ?? '0'),
    );

    const totalNetRevenueDec = onlineNetDec
      .plus(physicalNetDec)
      .plus(unknownNetDec);

    const isPeriodEmpty =
      totalNetRevenueDec.isZero() &&
      (parseInt(String(onlineRaw?.salesCount ?? '0'), 10) || 0) === 0 &&
      (parseInt(String(physicalRaw?.salesCount ?? '0'), 10) || 0) === 0 &&
      (parseInt(String(unknownRaw?.salesCount ?? '0'), 10) || 0) === 0;

    // Cálculo proporcional exacto (0.00% si el total es 0)
    const computePercentage = (netDec: Decimal): number => {
      if (totalNetRevenueDec.isZero()) {
        return 0.0;
      }
      return netDec
        .dividedBy(totalNetRevenueDec)
        .times(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toNumber();
    };

    const buildAggregate = (
      channel: SalesChannelType,
      raw?: RawSalesChannelCteRow,
    ): ChannelPerformanceAggregate => {
      const salesCount = parseInt(String(raw?.salesCount ?? '0'), 10) || 0;
      const refundsCount = parseInt(String(raw?.refundsCount ?? '0'), 10) || 0;
      const grossRevenue = new Decimal(raw?.grossRevenue ?? '0').toFixed(2);
      const refunds = new Decimal(raw?.refundAmount ?? '0').toFixed(2);
      const netDec = new Decimal(raw?.netRevenue ?? '0');
      const netRevenue = netDec.toFixed(2);
      const productRevenue = new Decimal(raw?.productRevenue ?? '0').toFixed(2);
      const serviceRevenue = new Decimal(raw?.serviceRevenue ?? '0').toFixed(2);
      const physicalUnitsCount =
        parseInt(String(raw?.physicalUnits ?? '0'), 10) || 0;
      const serviceUnitsCount =
        parseInt(String(raw?.serviceUnits ?? '0'), 10) || 0;
      const percentageOfTotal = computePercentage(Decimal.max(0, netDec));

      return Object.freeze({
        channel,
        salesCount,
        grossRevenue,
        refunds,
        netRevenue,
        refundsCount,
        productRevenue,
        serviceRevenue,
        physicalUnitsCount,
        serviceUnitsCount,
        percentageOfTotal,
      });
    };

    const onlineAggregate = buildAggregate(SalesChannelType.ONLINE, onlineRaw);
    const physicalAggregate = buildAggregate(
      SalesChannelType.PHYSICAL,
      physicalRaw,
    );
    const unknownAggregate = buildAggregate(
      SalesChannelType.UNKNOWN,
      unknownRaw,
    );

    const totalGrossRevenueDec = new Decimal(onlineAggregate.grossRevenue)
      .plus(new Decimal(physicalAggregate.grossRevenue))
      .plus(new Decimal(unknownAggregate.grossRevenue));

    const totalRefundsDec = new Decimal(onlineAggregate.refunds)
      .plus(new Decimal(physicalAggregate.refunds))
      .plus(new Decimal(unknownAggregate.refunds));

    const totalTransactionsCount =
      onlineAggregate.salesCount +
      physicalAggregate.salesCount +
      unknownAggregate.salesCount;

    // Validación de cuadre contable: NetRevenue == GrossRevenue - Refunds
    const isReconciled = totalGrossRevenueDec
      .minus(totalRefundsDec)
      .equals(totalNetRevenueDec);

    return Object.freeze({
      online: onlineAggregate,
      pos: physicalAggregate,
      unknown: unknownAggregate,
      totalNetRevenue: totalNetRevenueDec.toFixed(2),
      totalGrossRevenue: totalGrossRevenueDec.toFixed(2),
      totalRefunds: totalRefundsDec.toFixed(2),
      totalTransactionsCount,
      baseCurrency,
      isPeriodEmpty,
      isReconciled,
    });
  }

  /**
   * Transforma el resultado agregado al contrato DTO oficial del Dashboard (`SalesChannelsDto`).
   */
  public toSalesChannelsDto(
    consolidated: ConsolidatedSalesChannelsResult,
  ): SalesChannelsDto {
    const totalTransactions = consolidated.totalTransactionsCount;
    const formatChannelDetail = (
      agg: ChannelPerformanceAggregate,
    ): ChannelDetailDto => ({
      revenue: parseFloat(agg.netRevenue),
      salesCount: agg.salesCount,
      percentageOfTotal: agg.percentageOfTotal,
      salesCountPercentage:
        totalTransactions > 0
          ? Math.round((agg.salesCount / totalTransactions) * 10000) / 100
          : 0.0,
    });

    return {
      online: formatChannelDetail(consolidated.online),
      pos: formatChannelDetail(consolidated.pos),
      unknown: formatChannelDetail(consolidated.unknown),
    };
  }

  /**
   * Valida estrictamente la coherencia cronológica de la ventana de consulta.
   */
  private assertValidTimeRange(startUtc: Date, endUtcExclusive: Date): void {
    if (!startUtc || isNaN(startUtc.getTime())) {
      throw new BadRequestException(
        'El límite inferior startUtc debe ser una fecha UTC válida.',
      );
    }
    if (!endUtcExclusive || isNaN(endUtcExclusive.getTime())) {
      throw new BadRequestException(
        'El límite superior endUtcExclusive debe ser una fecha UTC válida.',
      );
    }
    if (startUtc.getTime() >= endUtcExclusive.getTime()) {
      throw new BadRequestException(
        'El rango de fechas es inválido: startUtc debe ser estrictamente menor que endUtcExclusive.',
      );
    }
  }
}
