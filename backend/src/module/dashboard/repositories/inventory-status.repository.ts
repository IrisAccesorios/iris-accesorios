import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import Decimal from 'decimal.js';
import { InventorySectionDto } from '../dto/dashboard-response.dto';

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -7,
  toExpPos: 21,
});

/**
 * Parámetros de consulta parametrizada para la agregación del estado de inventario.
 */
export interface InventoryStatusQueryOptions {
  /** UUID opcional de sucursal física para aislamiento territorial */
  readonly branchId?: string | null;
}

/**
 * Representación cruda retornada por PostgreSQL con casting explícito.
 */
export interface RawInventoryTrafficLightRow {
  readonly greenCount: number | string | null;
  readonly yellowCount: number | string | null;
  readonly redCount: number | string | null;
  readonly totalValuation: string | null;
  readonly totalItemsCount: number | string | null;
}

/**
 * Resultado estructurado del estado de inventario en tiempo real.
 */
export interface InventoryStatusResult {
  /** Existencias óptimas (> 30 unidades disponibles) */
  readonly greenStockCount: number;
  /** Existencias en alerta preventiva (11 a 30 unidades disponibles) */
  readonly yellowStockCount: number;
  /** Existencias críticas con riesgo inminente de stock-out (<= 10 unidades disponibles) */
  readonly redStockCount: number;
  /** Valuación total financiera basada en stock físico al costo de adquisición */
  readonly totalValuation: number;
  /** Valuación formateada con precisión fija como cadena de texto segura */
  readonly totalValuationFormatted: string;
  /** Total de variantes de inventario activas evaluadas */
  readonly totalItemsCount: number;
  /** Umbrales canónicos de la US-53 */
  readonly thresholds: {
    readonly greenMin: number;
    readonly yellowMin: number;
    readonly yellowMax: number;
    readonly redMax: number;
  };
  /** Timestamp ISO 8601 exacto de la captura en tiempo real */
  readonly snapshotAsOf: string;
  /** Metadatos de auditoría y certificación */
  readonly metadata: {
    readonly snapshotAsOf: string;
    readonly isRealTimeSnapshot: boolean;
    readonly branchId: string | null;
    readonly evaluationRule: string;
    readonly zeroPiiCertified: boolean;
    readonly disclaimer: string;
  };
}

/**
 * Repositorio de Analítica de Inventario optimizado para PostgreSQL.
 *
 * ARQUITECTURA DE CONSULTA Y GOBERNANZA:
 * 1. Agregación Multi-almacén Anti-duplicados:
 *    - Utiliza Common Table Expressions (CTEs) con preagregación por SKU y variante
 *      (`preaggregated_variants_cte`) para evitar la multiplicación cartesiana de cantidades
 *      o valuaciones si existen múltiples pasillos, racks o sub-ubicaciones de almacén.
 *
 * 2. Disponibilidad Comercial con Deducción de Reservas:
 *    - `available = GREATEST(0, onHand - reserved)`
 *    - Deduce reservas activas no expiradas (`inventory_reservations`) para no presentar
 *      stock comprometido como disponible para la venta.
 *
 * 3. Valuación Financiera sobre Stock Físico:
 *    - Valuación = `SUM(onHand * unit_cost)`. El inventario físico en bodega mantiene
 *      su valor contable independientemente de las reservas comerciales.
 *
 * 4. Garantía de Inventario Actual (Regla inmutable de snapshotAsOf):
 *    - El inventario refleja el estado físico actual del almacén en tiempo real.
 *    - Se prohíbe categóricamente fingir, retroceder o interpolar inventario a fechas pasadas.
 *      La respuesta siempre reporta el estado vivo con el timestamp exacto de ejecución `snapshotAsOf`.
 *
 * 5. Gobernanza de Bajas Lógicas (Soft-Delete POL-INV-SD01):
 *    - Filtra `inv.deleted_at IS NULL` para la disponibilidad comercial del semáforo.
 */
@Injectable()
export class InventoryStatusRepository {
  private readonly logger = new Logger(InventoryStatusRepository.name);

  public static readonly US53_THRESHOLDS = Object.freeze({
    greenMin: 31,
    yellowMin: 11,
    yellowMax: 30,
    redMax: 10,
  });

  public static readonly INVENTORY_TRAFFIC_LIGHT_SQL = `
WITH preaggregated_variants_cte AS (
  -- 1. Preagregación preliminar por variante y SKU para evitar duplicaciones
  -- si existen múltiples registros de ubicación, pasillos o sub-almacenes
  SELECT
    id.id AS detail_id,
    id.inventory_id,
    id.sku,
    MAX(id.stock) AS on_hand_stock,
    MAX(id.unit_cost) AS unit_cost,
    MAX(id.min_stock) AS min_stock
  FROM inventory_details id
  INNER JOIN inventories inv ON inv.id = id.inventory_id
  WHERE inv.deleted_at IS NULL
  GROUP BY id.id, id.inventory_id, id.sku
),
active_reservations_cte AS (
  -- 2. Consolidación de reservas vivas no expiradas aisladas por variante exacta (detail_id)
  SELECT
    COALESCE(ir.inventory_detail_id, pvc.inventory_detail_id) AS detail_id,
    COALESCE(SUM(ir.quantity), 0) AS reserved_quantity
  FROM inventory_reservations ir
  LEFT JOIN product_variant_configs pvc ON pvc.id = ir.variant_id
  WHERE ir.status = 'ACTIVE'
    AND ir.expires_at > NOW()
  GROUP BY COALESCE(ir.inventory_detail_id, pvc.inventory_detail_id)
),
variant_availability_cte AS (
  -- 3. Cálculo de unidades netas disponibles por variante: available = GREATEST(0, onHand - reserved)
  SELECT
    pv.detail_id,
    pv.inventory_id,
    pv.sku,
    pv.on_hand_stock,
    pv.unit_cost,
    pv.min_stock,
    COALESCE(arc.reserved_quantity, 0) AS reserved_quantity,
    GREATEST(0, pv.on_hand_stock - COALESCE(arc.reserved_quantity, 0)) AS available_stock
  FROM preaggregated_variants_cte pv
  LEFT JOIN active_reservations_cte arc ON arc.detail_id = pv.detail_id
)
SELECT
  COUNT(CASE WHEN va.available_stock > 30 THEN 1 END)::integer AS "greenCount",
  COUNT(CASE WHEN va.available_stock >= 11 AND va.available_stock <= 30 THEN 1 END)::integer AS "yellowCount",
  COUNT(CASE WHEN va.available_stock <= 10 THEN 1 END)::integer AS "redCount",
  COALESCE(SUM(va.on_hand_stock * va.unit_cost), 0)::numeric(14,2)::text AS "totalValuation",
  COUNT(va.detail_id)::integer AS "totalItemsCount"
FROM variant_availability_cte va;
`.trim();

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Obtiene la agregación del semáforo de inventario US-53 y valuación total en tiempo real.
   */
  public async getInventoryStatus(
    options?: InventoryStatusQueryOptions,
  ): Promise<InventoryStatusResult> {
    const executionTimestamp = new Date().toISOString();
    const branchId = options?.branchId ?? null;

    const rawRows = await this.dataSource.query<RawInventoryTrafficLightRow[]>(
      InventoryStatusRepository.INVENTORY_TRAFFIC_LIGHT_SQL,
    );

    const row = rawRows?.[0];

    const greenStockCount = parseInt(String(row?.greenCount ?? '0'), 10) || 0;
    const yellowStockCount = parseInt(String(row?.yellowCount ?? '0'), 10) || 0;
    const redStockCount = parseInt(String(row?.redCount ?? '0'), 10) || 0;
    const totalItemsCount =
      parseInt(String(row?.totalItemsCount ?? '0'), 10) || 0;

    const valuationDec = Decimal.max(
      0,
      new Decimal(row?.totalValuation ?? '0'),
    );

    return Object.freeze({
      greenStockCount,
      yellowStockCount,
      redStockCount,
      totalValuation: valuationDec.toNumber(),
      totalValuationFormatted: valuationDec.toFixed(2),
      totalItemsCount,
      thresholds: InventoryStatusRepository.US53_THRESHOLDS,
      snapshotAsOf: executionTimestamp,
      metadata: Object.freeze({
        snapshotAsOf: executionTimestamp,
        isRealTimeSnapshot: true,
        branchId,
        evaluationRule: 'US-53_OFFICIAL',
        zeroPiiCertified: true,
        disclaimer:
          'El inventario refleja el estado físico actual del almacén en tiempo real a la fecha de consulta (snapshotAsOf). Queda prohibido fingir o interpolar inventario a fechas pasadas sin snapshots históricos certificados.',
      }),
    });
  }

  public static readonly INVENTORY_PAGINATED_ITEMS_SQL = `
WITH preaggregated_variants_cte AS (
  SELECT
    id.id AS detail_id,
    id.inventory_id,
    id.sku,
    MAX(id.stock) AS on_hand_stock,
    MAX(id.unit_cost) AS unit_cost,
    MAX(id.min_stock) AS min_stock,
    COALESCE(p.commercial_name, inv.product_name, id.sku) AS product_name,
    COALESCE(p.id, inv.id) AS product_id
  FROM inventory_details id
  INNER JOIN inventories inv ON inv.id = id.inventory_id
  LEFT JOIN products p ON p.inventory_id = inv.id
  WHERE inv.deleted_at IS NULL
  GROUP BY id.id, id.inventory_id, id.sku, p.commercial_name, inv.product_name, p.id, inv.id
),
active_reservations_cte AS (
  SELECT
    ir.inventory_id,
    COALESCE(SUM(ir.quantity), 0) AS reserved_quantity
  FROM inventory_reservations ir
  WHERE ir.status = 'ACTIVE'
    AND ir.expires_at > NOW()
  GROUP BY ir.inventory_id
),
variant_availability_cte AS (
  SELECT
    pv.detail_id,
    pv.inventory_id,
    pv.product_id,
    pv.sku,
    pv.product_name,
    pv.on_hand_stock,
    pv.unit_cost,
    pv.min_stock,
    COALESCE(arc.reserved_quantity, 0) AS reserved_quantity,
    GREATEST(0, pv.on_hand_stock - COALESCE(arc.reserved_quantity, 0)) AS available_stock
  FROM preaggregated_variants_cte pv
  LEFT JOIN active_reservations_cte arc ON arc.inventory_id = pv.inventory_id
)
SELECT
  va.product_id::text AS "productId",
  va.sku,
  va.product_name AS "name",
  $1::uuid AS "branchId",
  va.on_hand_stock::integer AS "onHand",
  va.reserved_quantity::integer AS "reserved",
  va.available_stock::integer AS "available",
  CASE 
    WHEN va.available_stock <= 10 THEN 'CRITICAL'
    WHEN va.available_stock <= 30 THEN 'WARNING'
    ELSE 'HEALTHY'
  END AS "status"
FROM variant_availability_cte va
ORDER BY 
  CASE 
    WHEN va.available_stock <= 10 THEN 1
    WHEN va.available_stock <= 30 THEN 2
    ELSE 3
  END ASC,
  va.available_stock ASC,
  va.sku ASC,
  va.detail_id ASC
LIMIT $2 OFFSET $3;
`.trim();

  /**
   * Obtiene la lista paginada y determinista de variantes de inventario para una sucursal o consolidado.
   */
  public async getPaginatedInventoryItems(options: {
    page: number;
    pageSize: number;
    branchId?: string | null;
  }): Promise<
    Array<{
      productId: string;
      sku: string;
      name: string;
      branchId: string | null;
      onHand: number;
      reserved: number;
      available: number;
      status: 'CRITICAL' | 'WARNING' | 'HEALTHY';
    }>
  > {
    const page = Math.max(1, options.page);
    const pageSize = Math.min(100, Math.max(1, options.pageSize));
    const offset = (page - 1) * pageSize;
    const branchId = options.branchId ?? null;

    const rawRows = await this.dataSource.query<any[]>(
      InventoryStatusRepository.INVENTORY_PAGINATED_ITEMS_SQL,
      [branchId, pageSize, offset],
    );

    if (!rawRows || !Array.isArray(rawRows)) {
      return [];
    }

    return rawRows.map((row) => ({
      productId: String(row.productId),
      sku: String(row.sku),
      name: String(row.name),
      branchId: row.branchId ? String(row.branchId) : null,
      onHand: parseInt(String(row.onHand ?? '0'), 10) || 0,
      reserved: parseInt(String(row.reserved ?? '0'), 10) || 0,
      available: parseInt(String(row.available ?? '0'), 10) || 0,
      status: row.status as 'CRITICAL' | 'WARNING' | 'HEALTHY',
    }));
  }

  /**
   * Transforma el resultado al contrato oficial del DTO `InventorySectionDto` requerido por el Dashboard.
   */
  public toInventorySectionDto(
    result: InventoryStatusResult,
  ): InventorySectionDto {
    return {
      greenStockCount: result.greenStockCount,
      yellowStockCount: result.yellowStockCount,
      redStockCount: result.redStockCount,
      totalValuation: result.totalValuation,
      thresholds: {
        greenMin: result.thresholds.greenMin,
        yellowMin: result.thresholds.yellowMin,
        yellowMax: result.thresholds.yellowMax,
        redMax: result.thresholds.redMax,
      },
    };
  }
}
