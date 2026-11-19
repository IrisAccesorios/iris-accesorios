import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  PeriodInfoDto,
  ComparisonInfoDto,
  SummarySectionDto,
  TicketAverageDto,
  SalesTimePointDto,
  TopProductItemDto,
  CustomerRetentionDto,
  SalesChannelsDto,
} from './dashboard-response.dto';
import {
  InventoryPaginationDto,
  InventoryItemDto,
} from './inventory-response.dto';

/**
 * Bloque de trazabilidad y gobernanza de calidad de datos (Data Quality & Observability).
 *
 * Expone indicadores clave de salud de datos para prevenir decisiones basadas en
 * anomalías o información incompleta (costos históricos faltantes, pedidos anónimos o canales desconocidos).
 */
export class DataQualityFlagsDto {
  @ApiProperty({
    example: false,
    description:
      'Indica si existen líneas de venta en el período sin snapshot de costo histórico asignado.',
  })
  hasMissingCostSnapshots!: boolean;

  @ApiProperty({
    example: 0.0,
    description:
      'Porcentaje de transacciones de producto sin costo unitario registrado (0.00% a 100.00%).',
  })
  missingCostPercentage!: number;

  @ApiProperty({
    example: 0,
    description:
      'Cantidad de órdenes sin canal de venta clasificable o en estado inconsistente.',
  })
  unclassifiedOrdersCount!: number;

  @ApiProperty({
    example: 0,
    description:
      'Cantidad de órdenes asignadas a canal UNKNOWN por falta de metadatos de origen.',
  })
  unknownChannelOrdersCount!: number;

  @ApiProperty({
    example: 0.0,
    description:
      'Monto total de ventas transaccionadas a través de canal UNKNOWN.',
  })
  unknownChannelRevenue!: number;

  @ApiProperty({
    example: 0.0,
    description:
      'Porcentaje de participación de ventas en canal UNKNOWN sobre el total de ingresos.',
  })
  unknownChannelPercentage!: number;

  @ApiProperty({
    example: 0,
    description:
      'Cantidad de órdenes ejecutadas por usuarios invitados (guest checkout / customer_id null).',
  })
  guestOrdersCount!: number;

  @ApiProperty({
    example: 0,
    description:
      'Cantidad de órdenes ejecutadas por clientes registrados y verificados.',
  })
  registeredOrdersCount!: number;

  @ApiPropertyOptional({
    example: 0.0,
    description:
      'Monto recaudado de compras anónimas no asociadas a un perfil de cliente fidelizado.',
  })
  unidentifiedRevenue?: number;

  @ApiPropertyOptional({
    example: 0.0,
    description:
      'Porcentaje de participación de ventas anónimas respecto al ingreso total.',
  })
  unidentifiedSalesPercentage?: number;

  @ApiProperty({
    example: [],
    type: [String],
    description:
      'Lista descriptiva de advertencias sobre la integridad de los datos para consumo de auditoría o UI.',
  })
  warnings!: string[];

  @ApiProperty({
    example: 100.0,
    description:
      'Índice global de completitud de datos (0.00 a 100.00, calculado matemáticamente).',
  })
  dataCompletenessScore!: number;

  @ApiProperty({
    example: true,
    description:
      'Certificación estricta de cumplimiento Zero-PII (sin datos personales de clientes en el payload).',
  })
  zeroPiiCertified!: boolean;
}

/**
 * Sección consolidada de inventario que integra conteos de semáforo US-53,
 * valuación total al costo, paginación e ítems detallados con corte en tiempo real.
 */
export class OverviewInventorySectionDto {
  @ApiProperty({
    example: '2026-10-15T22:00:00.000Z',
    description:
      'Timestamp ISO 8601 exacto de la captura del estado de inventario en tiempo real (snapshotAsOf).',
  })
  snapshotAsOf!: string;

  @ApiProperty({
    example: 145,
    description: 'Existencias óptimas (> 30 unidades disponibles).',
  })
  greenStockCount!: number;

  @ApiProperty({
    example: 24,
    description: 'Existencias en advertencia (11 - 30 unidades disponibles).',
  })
  yellowStockCount!: number;

  @ApiProperty({
    example: 8,
    description: 'Existencias críticas (<= 10 unidades disponibles).',
  })
  redStockCount!: number;

  @ApiProperty({
    example: 182450.75,
    description:
      'Valuación monetaria total de las existencias actuales calculada al último costo.',
  })
  totalValuation!: number;

  @ApiProperty({
    example: { greenMin: 31, yellowMin: 11, yellowMax: 30, redMax: 10 },
    description: 'Definición de los umbrales normativos de la US-53.',
  })
  thresholds!: {
    greenMin: number;
    yellowMin: number;
    yellowMax: number;
    redMax: number;
  };

  @ApiPropertyOptional({
    type: InventoryPaginationDto,
    description: 'Metadatos de paginación para la lista de ítems detallados.',
  })
  pagination?: InventoryPaginationDto;

  @ApiPropertyOptional({
    type: [InventoryItemDto],
    description:
      'Lista paginada de artículos físicos clasificados bajo la semaforización US-53.',
  })
  items?: InventoryItemDto[];
}

/**
 * DTO de Respuesta Consolidada del Dashboard (Overview).
 *
 * Agrupa todas las tarjetas analíticas, series temporales, ranking comercial,
 * semáforos de inventario, fidelización y observabilidad de datos en un solo contrato estructurado en camelCase.
 */
export class DashboardOverviewResponseDto {
  @ApiProperty({
    example: '2026-10-15T22:30:00.000Z',
    description:
      'Timestamp unificado de corte resuelto una única vez para toda la petición (Single Source of Truth).',
  })
  asOf!: string;

  @ApiProperty({
    type: PeriodInfoDto,
    description: 'Metadatos de la ventana temporal canónica consultada.',
  })
  period!: PeriodInfoDto;

  @ApiProperty({
    type: ComparisonInfoDto,
    description:
      'Metadatos de la ventana temporal de comparación previa (Like-for-Like o Ciclo Inmediato).',
  })
  comparison!: ComparisonInfoDto;

  @ApiProperty({
    type: SummarySectionDto,
    description:
      'Tarjetas de resumen financiero (Ingresos netos, volumen de ventas y margen bruto).',
  })
  summary!: SummarySectionDto;

  @ApiProperty({
    type: TicketAverageDto,
    description:
      'Ticket promedio calculado con prevención de división por cero y alta precisión decimal.',
  })
  ticketAverage!: TicketAverageDto;

  @ApiProperty({
    type: [SalesTimePointDto],
    description:
      'Serie cronológica de puntos de venta e ingresos con densificación estricta (Zero-Filling).',
  })
  salesOverTime!: SalesTimePointDto[];

  @ApiProperty({
    type: OverviewInventorySectionDto,
    description:
      'Semáforo de existencias US-53, valuación física, paginación e ítems con su snapshotAsOf.',
  })
  inventory!: OverviewInventorySectionDto;

  @ApiProperty({
    type: [TopProductItemDto],
    description:
      'Ranking comercial de productos más vendidos libre de servicios y con existencias vivas.',
  })
  topProducts!: TopProductItemDto[];

  @ApiProperty({
    type: CustomerRetentionDto,
    description:
      'Métricas de retención y fidelización vitalicia US-52 (compras únicas vs recurrentes).',
  })
  customerRetention!: CustomerRetentionDto;

  @ApiProperty({
    type: SalesChannelsDto,
    description:
      'Desglose y participación de ingresos por canal (ONLINE, POS, UNKNOWN).',
  })
  salesChannels!: SalesChannelsDto;

  @ApiProperty({
    type: DataQualityFlagsDto,
    description:
      'Bloque de gobernanza y calidad de datos con métricas de advertencia sobre la información procesada.',
  })
  dataQuality!: DataQualityFlagsDto;
}
