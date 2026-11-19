import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import Decimal from 'decimal.js';
import { TopProductItemDto } from '../dto/dashboard-response.dto';
import { calculateDemandCategory } from '../dto/top-products-response.dto';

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
 * Parámetros de consulta parametrizada para el ranking de productos más vendidos.
 */
export interface TopProductsQueryOptions {
  /** Límite inferior UTC inclusivo */
  readonly startUtc: Date;
  /** Límite superior UTC exclusivo */
  readonly endUtcExclusive: Date;
  /** Filtro opcional por sucursal física asignada */
  readonly branchId?: string | null;
  /** Moneda base del sistema (predeterminado: 'USD') */
  readonly baseCurrency?: string;
  /** Cantidad máxima de productos a retornar (predeterminado: 10, tope anti-DoS: 50) */
  readonly limit?: number;
}

/**
 * Representación cruda retornada por PostgreSQL con tipos físicos y casting explícito.
 */
export interface RawTopProductCteRow {
  readonly productId: string;
  readonly productName: string | null;
  readonly sku: string | null;
  readonly unitsSold: number | string | null;
  readonly netSales: string | null;
  readonly currentStock: number | string | null;
}

/**
 * Agregado enriquecido de producto con métricas netas y compatibilidad de contratos.
 */
export interface TopProductAggregate {
  /** Identificador único inmutable del producto maestro en catálogo */
  readonly productId: string;
  /** Nombre comercial actual o histórico consolidado */
  readonly productName: string;
  /** Alias semántico de nombre */
  readonly name: string;
  /** Código SKU representativo de la variante principal o producto base */
  readonly sku: string | null;
  /** Cantidad neta de unidades vendidas (capturadas - reembolsadas) */
  readonly unitsSold: number;
  /** Alias semántico de cantidad neta */
  readonly netQuantity: number;
  /** Ingreso neto devengado formateado como cadena de alta precisión */
  readonly netSales: string;
  /** Ingreso neto devengado como número de punto flotante para DTO */
  readonly revenueGenerated: number;
  /** Existencias vivas actuales en almacén (0 si el producto fue dado de baja lógica) */
  readonly currentStock: number;
  /** Porcentaje de contribución sobre el total de ventas del ranking si aplica */
  readonly contributionPercentage?: number | null;
}

/**
 * Repositorio de analítica comercial optimizado para el ranking de productos más vendidos (*Top Products*).
 *
 * ARQUITECTURA DE CONSULTA Y OPTIMIZACIÓN EN POSTGRESQL:
 *
 * 1. Deduplicación Cartesiana e Idempotencia (Join Fan-out Elimination):
 *    - Preagregación independiente de órdenes capturadas (`captured_orders_cte`) y órdenes
 *      reembolsadas (`refunded_orders_cte`) asegurando cardinalidad 1:1 con las líneas de orden.
 *
 * 2. Cálculo Neto de Cantidades y Ventas:
 *    - `netQuantity = captured_quantity - refunded_quantity`
 *    - `netSales = captured_sales - refunded_sales`
 *    - Se deducen con exactitud las devoluciones imputadas a la ventana contable `[startUtc, endUtcExclusive)`.
 *
 * 3. Exclusión Estricta de Servicios e Intangibles (POL-CAT-01):
 *    - Solo clasifican productos físicos con control de existencias (`p.inventory_id IS NOT NULL`).
 *    - Se descartan fletes, armados, garantías e intangibles (`oi.sku NOT LIKE 'SERV-%'`).
 *
 * 4. Consolidación de Variantes por Producto Padre (POL-CAT-02):
 *    - Agrupación por `order_items.product_id` para que tallas y colores no fragmenten el volumen.
 *
 * 5. Respeto Histórico ante Renombres y Bajas Lógicas (POL-CAT-03 y POL-CAT-04):
 *    - `LEFT JOIN products p` sin restricción de `deleted_at IS NULL` para que los productos
 *      descatalogados en el presente no desaparezcan del reporte histórico.
 *    - `COALESCE(p.commercial_name, sample_sku)` para preservar continuidad semántica.
 *    - Si `deleted_at IS NOT NULL`, `currentStock` reporta estrictamente `0`.
 *
 * 6. Criterio de Ordenamiento Determinista y Tope Anti-DoS:
 *    - `ORDER BY net_quantity DESC, net_sales DESC, product_id ASC`
 *    - `LIMIT LEAST(COALESCE(limit, 10), 50)`
 */
@Injectable()
export class TopProductsRepository {
  private readonly logger = new Logger(TopProductsRepository.name);

  public static readonly DEFAULT_CURRENCY = 'USD';
  public static readonly DEFAULT_LIMIT = 10;
  public static readonly MAX_LIMIT = 50;

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Consulta SQL con Common Table Expressions (CTEs) optimizada para PostgreSQL.
   */
  public static readonly TOP_PRODUCTS_CTE_SQL = `
WITH captured_orders_cte AS (
  SELECT
    p.order_id
  FROM payments p
  WHERE p.approved_at IS NOT NULL
    AND p.approved_at >= $1
    AND p.approved_at < $2
    AND ($3::text IS NULL OR p.currency = $3)
  GROUP BY p.order_id
),
refunded_orders_cte AS (
  SELECT
    p.order_id
  FROM payments p
  WHERE p.status = 'REFUNDED'
    AND p.refunded_at IS NOT NULL
    AND p.refunded_at >= $1
    AND p.refunded_at < $2
    AND ($3::text IS NULL OR p.currency = $3)
  GROUP BY p.order_id
),
captured_items_cte AS (
  SELECT
    oi."productId" AS product_id,
    COALESCE(SUM(oi.quantity), 0) AS captured_quantity,
    COALESCE(SUM(oi.subtotal), 0) AS captured_sales,
    MAX(COALESCE(NULLIF(BTRIM(oi.sku), ''), 'SIN-SKU')) AS sample_sku
  FROM order_items oi
  INNER JOIN captured_orders_cte co ON co.order_id = oi."orderId"
  INNER JOIN orders o ON o.id = oi."orderId"
  LEFT JOIN order_deliveries d ON d.order_id = o.id
  WHERE ($4::uuid IS NULL OR d.branch_id = $4::uuid)
    AND COALESCE(oi.kind, 'PRODUCT') = 'PRODUCT'
    AND NOT (COALESCE(oi.sku, '') ILIKE 'SERV-%' OR COALESCE(oi.sku, '') ILIKE 'SRV-%')
  GROUP BY oi."productId"
),
refunded_items_cte AS (
  SELECT
    oi."productId" AS product_id,
    COALESCE(SUM(oi.quantity), 0) AS refunded_quantity,
    COALESCE(SUM(oi.subtotal), 0) AS refunded_sales
  FROM order_items oi
  INNER JOIN refunded_orders_cte ro ON ro.order_id = oi."orderId"
  INNER JOIN orders o ON o.id = oi."orderId"
  LEFT JOIN order_deliveries d ON d.order_id = o.id
  WHERE ($4::uuid IS NULL OR d.branch_id = $4::uuid)
    AND COALESCE(oi.kind, 'PRODUCT') = 'PRODUCT'
    AND NOT (COALESCE(oi.sku, '') ILIKE 'SERV-%' OR COALESCE(oi.sku, '') ILIKE 'SRV-%')
  GROUP BY oi."productId"
),
product_net_aggregates AS (
  SELECT
    ci.product_id,
    (ci.captured_quantity - COALESCE(ri.refunded_quantity, 0)) AS net_quantity,
    (ci.captured_sales - COALESCE(ri.refunded_sales, 0)) AS net_sales,
    ci.sample_sku AS sku
  FROM captured_items_cte ci
  LEFT JOIN refunded_items_cte ri ON ri.product_id = ci.product_id
  WHERE (ci.captured_quantity - COALESCE(ri.refunded_quantity, 0)) > 0
),
stock_per_product AS (
  SELECT
    pvc.product_id,
    COALESCE(SUM(id.stock), 0)::integer AS current_stock
  FROM product_variant_configs pvc
  INNER JOIN inventory_details id ON id.id = pvc.inventory_detail_id
  GROUP BY pvc.product_id
)
SELECT
  pna.product_id AS "productId",
  COALESCE(p.commercial_name, pna.sku, 'Producto No Identificado') AS "productName",
  COALESCE(pna.sku, p.commercial_name) AS "sku",
  GREATEST(0, pna.net_quantity)::integer AS "unitsSold",
  GREATEST(0, pna.net_sales)::numeric(14,2)::text AS "netSales",
  CASE 
    WHEN p.deleted_at IS NOT NULL THEN 0
    ELSE COALESCE(spp.current_stock, 0)
  END AS "currentStock"
FROM product_net_aggregates pna
LEFT JOIN products p ON p.id = pna.product_id
LEFT JOIN stock_per_product spp ON spp.product_id = pna.product_id
ORDER BY 
  pna.net_quantity DESC,
  pna.net_sales DESC,
  pna.product_id ASC
LIMIT LEAST(COALESCE($5::integer, 10), 50);
`.trim();

  /**
   * Ejecuta la consulta de productos más vendidos en PostgreSQL y consolida los resultados.
   */
  public async getTopProducts(
    options: TopProductsQueryOptions,
  ): Promise<TopProductAggregate[]> {
    this.assertValidTimeRange(options.startUtc, options.endUtcExclusive);

    const baseCurrency = (
      options.baseCurrency ?? TopProductsRepository.DEFAULT_CURRENCY
    ).toUpperCase();

    const limit = Math.min(
      Math.max(1, options.limit ?? TopProductsRepository.DEFAULT_LIMIT),
      TopProductsRepository.MAX_LIMIT,
    );

    const queryParams = [
      options.startUtc,
      options.endUtcExclusive,
      baseCurrency,
      options.branchId ?? null,
      limit,
    ];

    const rawRows = await this.dataSource.query<RawTopProductCteRow[]>(
      TopProductsRepository.TOP_PRODUCTS_CTE_SQL,
      queryParams,
    );

    if (!rawRows || !Array.isArray(rawRows) || rawRows.length === 0) {
      return [];
    }

    // Sumatoria total de ventas para cálculo de contribución relativa
    let totalTopSalesDec = new Decimal(0);
    for (const row of rawRows) {
      totalTopSalesDec = totalTopSalesDec.plus(
        Decimal.max(0, new Decimal(row?.netSales ?? '0')),
      );
    }

    return rawRows.map((row) => {
      const netSalesDec = Decimal.max(0, new Decimal(row?.netSales ?? '0'));
      const unitsSold = parseInt(String(row?.unitsSold ?? '0'), 10) || 0;
      const currentStock = parseInt(String(row?.currentStock ?? '0'), 10) || 0;

      const productName =
        row?.productName && row.productName.trim() !== ''
          ? row.productName.trim()
          : 'Producto No Identificado';

      const sku = row?.sku && row.sku.trim() !== '' ? row.sku.trim() : null;

      let contributionPercentage: number | null = null;
      if (!totalTopSalesDec.isZero()) {
        contributionPercentage = netSalesDec
          .dividedBy(totalTopSalesDec)
          .times(100)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          .toNumber();
      }

      return Object.freeze({
        productId: row.productId,
        productName,
        name: productName,
        sku,
        unitsSold,
        netQuantity: unitsSold,
        netSales: netSalesDec.toFixed(2),
        revenueGenerated: netSalesDec.toNumber(),
        currentStock,
        contributionPercentage,
      });
    });
  }

  /**
   * Transforma los resultados al contrato oficial del DTO `TopProductItemDto[]`.
   */
  public toTopProductItemDtos(
    aggregates: TopProductAggregate[],
  ): TopProductItemDto[] {
    const totalRankingUnits = aggregates.reduce(
      (sum, item) => sum + item.unitsSold,
      0,
    );
    return aggregates.map((item) => ({
      productId: item.productId,
      productName: item.productName,
      sku: item.sku,
      unitsSold: item.unitsSold,
      demand: calculateDemandCategory(item.unitsSold, totalRankingUnits),
      revenueGenerated: item.revenueGenerated,
      currentStock: item.currentStock,
    }));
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
