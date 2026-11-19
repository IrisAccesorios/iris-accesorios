import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Estados del semáforo de inventario según la US-53.
 */
export enum InventoryTrafficLightStatus {
  CRITICAL = 'CRITICAL',
  WARNING = 'WARNING',
  HEALTHY = 'HEALTHY',
}

/**
 * Función utilitaria para determinar el estado semafórico US-53 a partir del stock disponible:
 * - CRITICAL: <= 10 unidades.
 * - WARNING: 11 a 30 unidades.
 * - HEALTHY: > 30 unidades.
 */
export function resolveInventoryTrafficLightStatus(
  available: number,
): InventoryTrafficLightStatus {
  if (available <= 10) {
    return InventoryTrafficLightStatus.CRITICAL;
  }
  if (available <= 30) {
    return InventoryTrafficLightStatus.WARNING;
  }
  return InventoryTrafficLightStatus.HEALTHY;
}

/**
 * Función utilitaria que retorna la descripción legible del umbral aplicado.
 */
export function getAppliedThresholdDescription(
  status: InventoryTrafficLightStatus,
): string {
  switch (status) {
    case InventoryTrafficLightStatus.CRITICAL:
      return 'CRITICAL: <= 10 unidades disponibles (Riesgo inminente de rotura de stock)';
    case InventoryTrafficLightStatus.WARNING:
      return 'WARNING: 11 - 30 unidades disponibles (Alerta preventiva de reabastecimiento)';
    case InventoryTrafficLightStatus.HEALTHY:
      return 'HEALTHY: > 30 unidades disponibles (Nivel de existencias óptimo)';
  }
}

/**
 * Paginación determinista del resultado.
 */
export class InventoryPaginationDto {
  @ApiProperty({
    example: 85,
    description: 'Total de variantes/artículos encontrados.',
  })
  total!: number;

  @ApiProperty({ example: 1, description: 'Página actual consultada.' })
  page!: number;

  @ApiProperty({
    example: 20,
    description: 'Cantidad de registros por página.',
  })
  pageSize!: number;

  @ApiProperty({ example: 5, description: 'Total de páginas calculadas.' })
  totalPages!: number;
}

/**
 * Resumen consolidado de conteos por categoría de semáforo US-53.
 */
export class InventorySummaryCountsDto {
  @ApiProperty({
    example: 6,
    description:
      'Cantidad de artículos en estado CRITICAL (disponible <= 10 unidades).',
  })
  criticalCount!: number;

  @ApiProperty({
    example: 18,
    description:
      'Cantidad de artículos en estado WARNING (disponible entre 11 y 30 unidades).',
  })
  warningCount!: number;

  @ApiProperty({
    example: 45,
    description:
      'Cantidad de artículos en estado HEALTHY (disponible > 30 unidades).',
  })
  healthyCount!: number;
}

/**
 * Elemento individual de inventario proyectado en la respuesta.
 */
export class InventoryItemDto {
  @ApiProperty({
    example: '8f3b1b9e-6479-4d6f-871d-289568b209a1',
    description: 'UUID inmutable del producto maestro en catálogo.',
  })
  productId!: string;

  @ApiProperty({
    example: 'SKU-SMART-001',
    description: 'Código SKU único de la variante física.',
  })
  sku!: string;

  @ApiProperty({
    example: 'Smartphone X Pro 128GB',
    description: 'Nombre comercial consolidado del producto.',
  })
  name!: string;

  @ApiPropertyOptional({
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    nullable: true,
    description:
      'UUID de sucursal física asignada o null si es inventario global.',
  })
  branchId?: string | null;

  @ApiProperty({
    example: 45,
    description: 'Existencias físicas reales en mano en el almacén (onHand).',
  })
  onHand!: number;

  @ApiProperty({
    example: 10,
    description:
      'Unidades comprometidas en órdenes activas no surtidas (reserved).',
  })
  reserved!: number;

  @ApiProperty({
    example: 35,
    description:
      'Unidades netas comercialmente disponibles (available = max(0, onHand - reserved)).',
  })
  available!: number;

  @ApiProperty({
    enum: InventoryTrafficLightStatus,
    example: InventoryTrafficLightStatus.HEALTHY,
    description: 'Categoría del semáforo US-53 (CRITICAL, WARNING, HEALTHY).',
  })
  status!: InventoryTrafficLightStatus;

  @ApiProperty({
    example: 'HEALTHY: > 30 unidades disponibles (Nivel de existencias óptimo)',
    description:
      'Descripción del umbral de negocio aplicado para clasificar el estado.',
  })
  appliedThreshold!: string;
}

/**
 * DTO de respuesta estructurada para el estado de inventario.
 */
export class InventoryResponseDto {
  @ApiProperty({
    example: '2026-10-15T21:55:00.000Z',
    description:
      'Timestamp ISO 8601 exacto de la captura del estado en tiempo real (prohibida la interpolación retrospectiva).',
  })
  snapshotAsOf!: string;

  @ApiProperty({ type: InventoryPaginationDto })
  pagination!: InventoryPaginationDto;

  @ApiProperty({ type: InventorySummaryCountsDto })
  summaryCounts!: InventorySummaryCountsDto;

  @ApiProperty({ type: [InventoryItemDto] })
  items!: InventoryItemDto[];
}
