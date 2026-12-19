/**
 * DTOs de salida para la API analítica del Dashboard.
 *
 * POLÍTICA ESTRICTA DE PRIVACIDAD Y EXCLUSIÓN DE PII (GDPR / OWASP / PCI-DSS):
 * 1. Exclusión Absoluta de Datos Personales Identificables (Zero-PII):
 *    - Queda estrictamente prohibido exponer nombres, apellidos, correos electrónicos,
 *      números telefónicos, direcciones residenciales o identificadores de clientes individuales.
 * 2. Protección de Datos Financieros Sensibles (PCI-DSS):
 *    - Queda prohibida la exposición de números de tarjeta (PAN), CVVs, tokens de cliente de pasarela,
 *      claves secretas o identificadores internos de cuentas bancarias.
 * 3. Anonimización y Agregación:
 *    - Todos los datos retornados deben ser exclusivamente conteos discretos, agregaciones financieras
 *      consolidadas, porcentajes relativos o tendencias analíticas agregadas.
 */

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DashboardGranularity, ComparisonType } from '../enums/dashboard.enums';

export class PeriodInfoDto {
  @ApiProperty({ example: '2026-10-01T00:00:00.000Z' })
  startDate!: string;

  @ApiProperty({ example: '2026-10-12T21:20:00.000Z' })
  endDate!: string;

  @ApiProperty({
    enum: DashboardGranularity,
    example: DashboardGranularity.WEEK,
  })
  granularity!: DashboardGranularity;

  @ApiProperty({ example: 'America/El_Salvador' })
  timezone!: string;
}

export class ComparisonInfoDto {
  @ApiProperty({
    enum: ComparisonType,
    example: ComparisonType.LIKE_FOR_LIKE,
    description: 'Modalidad de comparación aplicada',
  })
  mode!: ComparisonType;

  @ApiProperty({
    enum: ComparisonType,
    example: ComparisonType.LIKE_FOR_LIKE,
    description: 'Alias retrocompatible para mode',
  })
  type!: ComparisonType;

  @ApiPropertyOptional({ example: '2026-09-01T06:00:00.000Z' })
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-09-13T06:00:00.000Z' })
  endDate?: string;

  @ApiPropertyOptional({
    example: '2026-09-01',
    description: 'Fecha local de inicio formateada YYYY-MM-DD',
  })
  formattedStartDate?: string;

  @ApiPropertyOptional({
    example: '2026-09-12',
    description: 'Fecha local de fin inclusiva formateada YYYY-MM-DD',
  })
  formattedEndDate?: string;

  @ApiPropertyOptional({
    example:
      'vs. período equivalente del mes anterior (2026-09-01 al 2026-09-12)',
    description: 'Etiqueta contextual dinámica para UI sin hardcodes',
  })
  label?: string;

  @ApiPropertyOptional({
    example: 'vs. mes ant. (equiv.)',
    description: 'Etiqueta abreviada para chips o badges del frontend',
  })
  shortLabel?: string;

  @ApiProperty({ example: true })
  isAvailable!: boolean;
}

export class MetricCardDto {
  @ApiPropertyOptional({ example: 24580.5, nullable: true })
  currentValue!: number | null;

  @ApiPropertyOptional({ example: 21300.0, nullable: true })
  previousValue!: number | null;

  @ApiPropertyOptional({
    example: 3280.5,
    nullable: true,
    description: 'Diferencia absoluta exacta: currentValue - previousValue',
  })
  absoluteChange?: number | null;

  @ApiPropertyOptional({ example: 15.4, nullable: true })
  changePercentage!: number | null;

  @ApiPropertyOptional({
    example: 'HISTORICAL_COST_SNAPSHOT_UNAVAILABLE',
    nullable: true,
    description: 'Motivo específico de indisponibilidad',
  })
  unavailableReason?: string | null;

  @ApiPropertyOptional({
    example: 'AVAILABLE',
    nullable: true,
    description: 'Estado del cálculo de rentabilidad',
  })
  profitabilityStatus?: string | null;

  @ApiProperty({
    example: 'UP',
    enum: ['UP', 'DOWN', 'FLAT', 'N_A', 'NEUTRAL', 'NEW_GROWTH', 'UNKNOWN'],
    description:
      'Etiqueta semántica de tendencia para consumo del frontend (UP, DOWN, FLAT, N_A)',
  })
  trend!: 'UP' | 'DOWN' | 'FLAT' | 'N_A' | (string & {});

  @ApiPropertyOptional({
    example: '+15.40%',
    description:
      'Representación en texto formateado de la variación para la UI',
  })
  formattedChange?: string;

  @ApiPropertyOptional({ example: true })
  isAvailable?: boolean;

  @ApiPropertyOptional({
    example: 'HISTORICAL_COST_SNAPSHOT_UNAVAILABLE',
    nullable: true,
  })
  reason?: string | null;
}

export class TicketAverageDto {
  @ApiPropertyOptional({
    example: '45.50',
    nullable: true,
    description:
      'Ticket promedio actual formateado con precisión fija como cadena de texto',
  })
  currentValue!: string | number | null;

  @ApiPropertyOptional({
    example: '42.00',
    nullable: true,
    description:
      'Ticket promedio del período anterior formateado con precisión fija',
  })
  previousValue!: string | number | null;

  @ApiPropertyOptional({
    example: 3.5,
    nullable: true,
    description: 'Diferencia absoluta exacta entre períodos',
  })
  absoluteChange?: number | null;

  @ApiPropertyOptional({
    example: 8.33,
    nullable: true,
    description: 'Variación porcentual respecto al período anterior',
  })
  changePercentage!: number | null;

  @ApiProperty({
    example: 'UP',
    enum: ['UP', 'DOWN', 'FLAT', 'N_A'],
    description:
      'Etiqueta semántica de tendencia para consumo del frontend (UP, DOWN, FLAT, N_A)',
  })
  trend!: 'UP' | 'DOWN' | 'FLAT' | 'N_A' | (string & {});

  @ApiPropertyOptional({
    example: '+8.33%',
    description:
      'Representación en texto formateado de la variación para la UI',
  })
  formattedChange?: string;

  @ApiPropertyOptional({ example: true })
  isAvailable?: boolean;

  @ApiPropertyOptional({
    example: 'NO_COMPLETED_SALES',
    nullable: true,
    description:
      'Causa explicativa de indisponibilidad (ej. NO_COMPLETED_SALES)',
  })
  reason?: string | null;
}

export class FinancialBreakdownDto {
  @ApiProperty({ example: 10000.0, description: 'Cobros brutos recaudados' })
  collectedGross!: number;

  @ApiProperty({
    example: 500.0,
    description: 'Devoluciones y reembolsos del período',
  })
  refunds!: number;

  @ApiProperty({
    example: 250.0,
    description: 'Descuentos comerciales aplicados',
  })
  discounts!: number;

  @ApiProperty({
    example: 1150.0,
    nullable: true,
    description:
      'IVA calculado. null = no disponible en la ruta alternativa; 0 = impuesto calculado en cero.',
  })
  taxes!: number | null;

  @ApiProperty({ example: 9500.0, description: 'Ingresos netos devengados' })
  netRevenue!: number;
}

export class SummarySectionDto {
  @ApiProperty({ type: MetricCardDto })
  totalRevenue!: MetricCardDto;

  @ApiProperty({ type: MetricCardDto })
  totalSalesCount!: MetricCardDto;

  @ApiProperty({ type: MetricCardDto })
  grossProfit!: MetricCardDto;

  @ApiPropertyOptional({ type: TicketAverageDto })
  ticketAverage?: TicketAverageDto;

  @ApiPropertyOptional({ type: FinancialBreakdownDto })
  breakdown?: FinancialBreakdownDto;
}

/**
 * DTO para la respuesta del endpoint /api/v1/dashboard/summary.
 * Exclusivamente numérico y libre de PII.
 */
export class DashboardSummaryResponseDto {
  @ApiProperty({ type: SummarySectionDto })
  summary!: SummarySectionDto;

  @ApiProperty({ type: TicketAverageDto })
  ticketAverage!: TicketAverageDto;
}

export class SalesTimePointDto {
  @ApiProperty({ example: 'Semana 1' })
  bucket!: string;

  @ApiProperty({ example: '2026-10-01T00:00:00.000Z' })
  startDate!: string;

  @ApiProperty({ example: '2026-10-07T23:59:59.999Z' })
  endDate!: string;

  @ApiProperty({ example: 14200.0 })
  revenue!: number;

  @ApiProperty({ example: 180 })
  salesCount!: number;

  @ApiPropertyOptional({
    example: '14200.00',
    description: 'Ingreso formateado con precisión fija como cadena de texto',
  })
  formattedRevenue?: string;

  @ApiPropertyOptional({
    example: 78.89,
    nullable: true,
    description: 'Ticket promedio numérico del intervalo',
  })
  averageTicket?: number | null;

  @ApiPropertyOptional({
    example: '78.89',
    nullable: true,
    description: 'Ticket promedio formateado como cadena de texto',
  })
  formattedAverageTicket?: string | null;
}

export class InventorySectionDto {
  @ApiProperty({
    example: 145,
    description: 'Existencias óptimas (> 30 unidades)',
  })
  greenStockCount!: number;

  @ApiProperty({
    example: 24,
    description: 'Existencias en alerta (11 - 30 unidades)',
  })
  yellowStockCount!: number;

  @ApiProperty({
    example: 8,
    description: 'Existencias críticas (<= 10 unidades)',
  })
  redStockCount!: number;

  @ApiProperty({
    example: 182450.75,
    description: 'Valor total valuado al último costo',
  })
  totalValuation!: number;

  @ApiProperty({
    example: { greenMin: 31, yellowMin: 11, yellowMax: 30, redMax: 10 },
  })
  thresholds!: {
    greenMin: number;
    yellowMin: number;
    yellowMax: number;
    redMax: number;
  };
}

export class TopProductItemDto {
  @ApiProperty({ example: '8f3b1b9e-6479-4d6f-871d-289568b209a1' })
  productId!: string;

  @ApiProperty({ example: 'Smartphone X Pro 128GB' })
  productName!: string;

  @ApiPropertyOptional({ example: 'SKU-PHON-001' })
  sku?: string | null;

  @ApiProperty({ example: 45 })
  unitsSold!: number;

  @ApiProperty({
    enum: ['HIGH', 'MEDIUM', 'LOW'],
    example: 'HIGH',
    description:
      'Demanda según participación de unidades netas en el ranking devuelto (sumatoria de unitsSold de los productos mostrados; depende de limit). HIGH >=20%, MEDIUM >=5% y <20%, LOW <5%.',
  })
  demand!: 'HIGH' | 'MEDIUM' | 'LOW';

  @ApiPropertyOptional({
    example: 45,
    description:
      'Cantidad neta de unidades vendidas (alias semántico de unitsSold)',
  })
  netQuantity?: number;

  @ApiProperty({ example: 13455.0 })
  revenueGenerated!: number;

  @ApiPropertyOptional({ example: 38 })
  currentStock?: number;
}

export class CustomerRetentionDto {
  @ApiProperty({
    example: 195,
    description:
      'Cantidad de clientes anónimos con exactamente 1 orden histórica',
  })
  oneTimeBuyers!: number;

  @ApiProperty({
    example: 117,
    description: 'Cantidad de clientes anónimos con 2 o más órdenes históricas',
  })
  recurrentBuyers!: number;

  @ApiPropertyOptional({ example: 37.5, nullable: true })
  repeatCustomerRate!: number | null;

  @ApiProperty({ example: 312 })
  totalActiveCustomers!: number;
}

export class ChannelDetailDto {
  @ApiProperty({ example: 24580.5 })
  revenue!: number;

  @ApiProperty({ example: 312 })
  salesCount!: number;

  @ApiProperty({
    example: 100.0,
    description: 'Porcentaje de participación monetaria sobre ingresos netos',
  })
  percentageOfTotal!: number;

  @ApiPropertyOptional({
    example: 100.0,
    description: 'Porcentaje de participación sobre el total de operaciones',
  })
  salesCountPercentage?: number;
}

export class SalesChannelsDto {
  @ApiProperty({ type: ChannelDetailDto })
  online!: ChannelDetailDto;

  @ApiProperty({ type: ChannelDetailDto })
  pos!: ChannelDetailDto;

  @ApiProperty({ type: ChannelDetailDto })
  unknown!: ChannelDetailDto;
}

export class DataQualityFlagsDto {
  @ApiProperty({ example: true })
  hasMissingCostSnapshots!: boolean;

  @ApiProperty({ example: 0 })
  unclassifiedOrdersCount!: number;

  @ApiProperty({ example: 84 })
  guestOrdersCount!: number;

  @ApiProperty({ example: 228 })
  registeredOrdersCount!: number;
}

export class DashboardOverviewResponseDto {
  @ApiProperty({ example: '2026-10-12T21:20:00.000Z' })
  asOf!: string;

  @ApiProperty({ type: PeriodInfoDto })
  period!: PeriodInfoDto;

  @ApiProperty({ type: ComparisonInfoDto })
  comparison!: ComparisonInfoDto;

  @ApiProperty({ type: SummarySectionDto })
  summary!: SummarySectionDto;

  @ApiProperty({ type: TicketAverageDto })
  ticketAverage!: TicketAverageDto;

  @ApiProperty({ type: [SalesTimePointDto] })
  salesOverTime!: SalesTimePointDto[];

  @ApiProperty({ type: InventorySectionDto })
  inventory!: InventorySectionDto;

  @ApiProperty({ type: [TopProductItemDto] })
  topProducts!: TopProductItemDto[];

  @ApiProperty({ type: CustomerRetentionDto })
  customerRetention!: CustomerRetentionDto;

  @ApiProperty({ type: SalesChannelsDto })
  salesChannels!: SalesChannelsDto;

  @ApiProperty({ type: DataQualityFlagsDto })
  dataQuality!: DataQualityFlagsDto;
}
