import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SalesChannelType } from '../interfaces/sales-fact.interface';

/**
 * Ventana temporal analizada para la distribución de canales de venta.
 */
export class SalesChannelsPeriodDto {
  @ApiProperty({
    example: '2026-10-01T00:00:00.000Z',
    description:
      'Límite inferior UTC inclusivo de la ventana analizada (ISO 8601).',
  })
  startDate!: string;

  @ApiProperty({
    example: '2026-10-31T23:59:59.999Z',
    description:
      'Límite superior UTC exclusivo de la ventana analizada (ISO 8601).',
  })
  endDate!: string;

  @ApiProperty({
    example: 'America/El_Salvador',
    description:
      'Zona horaria canónica IANA empleada para los cortes de negocio.',
  })
  timezone!: string;

  @ApiPropertyOptional({
    example: 'e3b0c442-98fc-1c14-9afb-4c8996fb9242',
    nullable: true,
    description:
      'UUID de sucursal física si la consulta está filtrada por territorialidad; null si es global.',
  })
  branchId?: string | null;
}

/**
 * Resumen consolidado global de ventas multicanal.
 */
export class SalesChannelsSummaryDto {
  @ApiProperty({
    example: '24580.50',
    description:
      'Ingreso neto total consolidado devengado en el período (grossRevenue - refunds) como cadena de texto segura.',
  })
  totalRevenue!: string;

  @ApiProperty({
    example: 24580.5,
    description:
      'Ingreso neto total como valor numérico para gráficos y visualización directa.',
  })
  totalRevenueNumber!: number;

  @ApiProperty({
    example: '25200.00',
    description:
      'Total de capturas brutas aprobadas en el período antes de deducir reembolsos.',
  })
  totalGrossRevenue!: string;

  @ApiProperty({
    example: '619.50',
    description:
      'Total acumulado de devoluciones y reembolsos imputados al período contable.',
  })
  totalRefunds!: string;

  @ApiProperty({
    example: 312,
    description: 'Cantidad total de transacciones de venta únicas confirmadas.',
  })
  totalSalesCount!: number;

  @ApiProperty({
    example: 8,
    description:
      'Cantidad total de eventos de devolución/reembolso registrados en el período.',
  })
  totalRefundsCount!: number;
}

/**
 * Desglose métrico de un canal específico de venta.
 */
export class SalesChannelItemDto {
  @ApiProperty({
    enum: SalesChannelType,
    example: SalesChannelType.ONLINE,
    description:
      'Identificador canónico del canal (PHYSICAL, ONLINE, UNKNOWN).',
  })
  channel!: SalesChannelType;

  @ApiProperty({
    example: 'E-commerce (Online)',
    description: 'Etiqueta legible del canal para la interfaz de usuario.',
  })
  channelName!: string;

  @ApiProperty({
    example: '18500.00',
    description:
      'Ingreso neto devengado en este canal (grossRevenue - refunds) formateado como cadena con precisión fija.',
  })
  revenue!: string;

  @ApiProperty({
    example: 18500.0,
    description:
      'Ingreso neto numérico para consumo de librerías de gráficos en el frontend.',
  })
  revenueNumber!: number;

  @ApiProperty({
    example: '18900.00',
    description:
      'Ingreso bruto capturado en este canal antes de restar devoluciones.',
  })
  grossRevenue!: string;

  @ApiProperty({
    example: '400.00',
    description:
      'Monto total de devoluciones y contracargos acreditados para este canal.',
  })
  refunds!: string;

  @ApiProperty({
    example: 228,
    description:
      'Cantidad de transacciones de venta únicas aprobadas en este canal.',
  })
  salesCount!: number;

  @ApiProperty({
    example: 4,
    description: 'Cantidad de devoluciones acreditadas imputadas a este canal.',
  })
  refundsCount!: number;

  @ApiPropertyOptional({
    example: 75.26,
    nullable: true,
    description:
      'Participación porcentual sobre el ingreso neto total consolidado (0.00 a 100.00). Retorna 0 si el total de ingresos es 0.',
  })
  share!: number | null;

  @ApiProperty({
    example: '75.26%',
    description:
      'Representación textual formateada del porcentaje con dos decimales y sufijo % ("0.00%" si no hay ventas).',
  })
  shareFormatted!: string;

  @ApiProperty({
    example: '17200.00',
    description:
      'Ingreso neto generado exclusivamente por mercancía física sujeta a control de existencias.',
  })
  productRevenue!: string;

  @ApiProperty({
    example: '1300.00',
    description:
      'Ingreso neto generado por servicios intangibles (flete, armado, garantía) exentos de stock.',
  })
  serviceRevenue!: string;

  @ApiProperty({
    example: 450,
    description:
      'Unidades de mercancía física vendidas (afectan inventario de almacén).',
  })
  physicalUnits!: number;

  @ApiProperty({
    example: 25,
    description:
      'Unidades de servicios intangibles comercializadas (sin impacto en inventario).',
  })
  serviceUnits!: number;
}

/**
 * DTO de respuesta para la distribución analítica de ventas por canal.
 */
export class SalesChannelsResponseDto {
  @ApiProperty({ type: SalesChannelsPeriodDto })
  period!: SalesChannelsPeriodDto;

  @ApiProperty({ type: SalesChannelsSummaryDto })
  summary!: SalesChannelsSummaryDto;

  @ApiPropertyOptional({
    example: 92.42,
    nullable: true,
    description:
      'Tasa de cobertura de datos identificados: porcentaje de ventas con origen comprobable (PHYSICAL + ONLINE) sobre el total incluyendo UNKNOWN.',
  })
  coverageRatio!: number | null;

  @ApiProperty({
    example: '92.42%',
    description:
      'Representación formateada del ratio de cobertura ("0.00%" si no hay ventas).',
  })
  coverageRatioFormatted!: string;

  @ApiProperty({
    example: 288,
    description:
      'Total de transacciones con canal de origen plenamente identificado y certificado (PHYSICAL + ONLINE).',
  })
  identifiedSalesCount!: number;

  @ApiProperty({
    example: 24,
    description:
      'Total de transacciones históricas o huérfanas sin trazabilidad de canal (UNKNOWN).',
  })
  unidentifiedSalesCount!: number;

  @ApiProperty({
    example: '22720.00',
    description:
      'Monto total de ingresos netos correspondientes a ventas identificadas.',
  })
  identifiedRevenue!: string;

  @ApiProperty({
    example: '1860.50',
    description:
      'Monto total de ingresos netos correspondientes a transacciones UNKNOWN preservadas.',
  })
  unidentifiedRevenue!: string;

  @ApiProperty({
    type: [SalesChannelItemDto],
    description:
      'Arreglo exhaustivo de canales canónicos (PHYSICAL, ONLINE, UNKNOWN) ordenados consistentemente.',
  })
  channels!: SalesChannelItemDto[];

  @ApiProperty({
    example: false,
    description:
      'Indica si el período consultado carece totalmente de transacciones y devoluciones.',
  })
  isPeriodEmpty!: boolean;

  @ApiProperty({
    example: true,
    description:
      'Certifica que la conciliación matemática cuadra al centavo: totalRevenue == totalGrossRevenue - totalRefunds.',
  })
  isReconciled!: boolean;
}
