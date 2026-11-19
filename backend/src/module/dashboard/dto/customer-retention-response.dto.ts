import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Ventana temporal analizada para la segmentación de retención de clientes.
 */
export class RetentionPeriodDto {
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
 * Métricas agregadas de un segmento específico de compradores (Compra Única o Recurrente).
 */
export class BuyerSegmentMetricsDto {
  @ApiProperty({
    example: 342,
    description:
      'Cantidad absoluta de clientes con identidad verificada pertenecientes a este segmento.',
  })
  count!: number;

  @ApiPropertyOptional({
    example: 64.53,
    nullable: true,
    description:
      'Porcentaje relativo sobre el total de clientes identificados activos en la ventana (0.00 a 100.00). Retorna null si el total es 0.',
  })
  percentage!: number | null;

  @ApiProperty({
    example: '64.53%',
    description:
      'Representación textual formateada del porcentaje con dos decimales y sufijo % ("0.00%" si no hay clientes).',
  })
  percentageFormatted!: string;

  @ApiPropertyOptional({
    example:
      'Clientes con exactamente 1 compra completada histórica acumulada en su ciclo de vida.',
    description: 'Definición semántica del segmento bajo la directriz US-52.',
  })
  description?: string;
}

/**
 * Métricas de ventas generadas por usuarios no registrados o compras en mostrador POS anónimas.
 *
 * POLÍTICA DE FIDELIZACIÓN:
 * Los usuarios invitados carecen de identificador persistente verificable (customerId IS NULL),
 * por lo que quedan taxativamente excluidos del denominador de la cohorte de lealtad para
 * prevenir la distorsión artificial de las tasas de retención.
 */
export class AnonymousSalesMetricsDto {
  @ApiProperty({
    example: 94,
    description:
      'Cantidad total de transacciones cerradas concretadas por usuarios invitados o clientes de mostrador no registrados.',
  })
  orderCount!: number;

  @ApiProperty({
    example: 4825.5,
    description:
      'Monto monetario total devengado correspondiente a ventas no identificadas.',
  })
  totalRevenue!: number;

  @ApiPropertyOptional({
    example: 15.06,
    nullable: true,
    description:
      'Participación porcentual de las órdenes anónimas sobre el volumen total de órdenes de la ventana.',
  })
  percentageOfTotalOrders!: number | null;

  @ApiPropertyOptional({
    example: 12.38,
    nullable: true,
    description:
      'Participación porcentual de los ingresos anónimos sobre los ingresos totales de la ventana.',
  })
  percentageOfTotalRevenue!: number | null;

  @ApiProperty({
    example: '15.06%',
    description:
      'Participación porcentual de órdenes anónimas formateada ("15.06%").',
  })
  percentageOfTotalOrdersFormatted!: string;

  @ApiProperty({
    example: '12.38%',
    description:
      'Participación porcentual de ingresos anónimos formateada ("12.38%").',
  })
  percentageOfTotalRevenueFormatted!: string;
}

/**
 * Metadatos de auditoría y gobernanza analítica de la segmentación.
 */
export class CustomerRetentionMetadataDto {
  @ApiProperty({
    example: 'US-52_CANONICAL',
    description:
      'Versión y directriz normativa aplicada para la segmentación de lealtad.',
  })
  ruleVersion!: string;

  @ApiProperty({
    example: 'CUMULATIVE_LIFETIME',
    description:
      'Alcance de evaluación: CUMULATIVE_LIFETIME evalúa el acumulado vitalicio histórico del cliente hasta la fecha de corte.',
  })
  evaluationScope!: string;

  @ApiProperty({
    example: true,
    description:
      'Certifica que los datos no exponen ningún dato personal identificable (Zero-PII Compliance).',
  })
  zeroPiiCertified!: boolean;
}

/**
 * DTO de respuesta principal para el endpoint de fidelización y retención de clientes.
 *
 * CONCILIACIÓN SEMÁNTICA OFICIAL (US-52 vs. TDD):
 * - oneTimeBuyers: Clientes con exactamente 1 compra completada histórica acumulada.
 * - repeatBuyers: Clientes con 2 o más compras completadas históricas acumuladas.
 * - La condición de recurrencia NO se restringe al período analizado; se basa en el
 *   historial global acumulado de compras del cliente hasta la fecha de corte.
 * - Clientes anónimos/invitados (customerId IS NULL) se reportan de forma aislada en
 *   unidentifiedSales / anonymousSales y quedan excluidos del cálculo de retención.
 */
export class CustomerRetentionResponseDto {
  @ApiProperty({
    type: RetentionPeriodDto,
    description: 'Ventana temporal y contexto de negocio analizado.',
  })
  period!: RetentionPeriodDto;

  @ApiProperty({
    example: 530,
    description:
      'Cantidad total de clientes con identidad verificada que realizaron transacciones efectivas en la ventana seleccionada (denominador de la cohorte activa).',
  })
  totalIdentifiedCustomers!: number;

  @ApiProperty({
    type: BuyerSegmentMetricsDto,
    description:
      'Clientes clasificados como Compra Única (exactamente 1 orden completada histórica acumulada en su ciclo de vida bajo la directriz US-52).',
  })
  oneTimeBuyers!: BuyerSegmentMetricsDto;

  @ApiProperty({
    type: BuyerSegmentMetricsDto,
    description:
      'Clientes clasificados como Recurrentes (2 o más órdenes completadas históricas acumuladas en su ciclo de vida bajo la directriz US-52).',
  })
  repeatBuyers!: BuyerSegmentMetricsDto;

  @ApiPropertyOptional({
    example: 35.47,
    nullable: true,
    description:
      'Tasa de clientes recurrentes (Repeat Customer Rate - RCR) calculada como (repeatBuyers.count / totalIdentifiedCustomers) * 100. Retorna null si totalIdentifiedCustomers es 0.',
  })
  repeatCustomerRate!: number | null;

  @ApiProperty({
    type: AnonymousSalesMetricsDto,
    description:
      'Volumen y recaudación de ventas realizadas por usuarios invitados o sin perfil verificado (excluidas del denominador de lealtad).',
  })
  unidentifiedSales!: AnonymousSalesMetricsDto;

  @ApiPropertyOptional({
    type: AnonymousSalesMetricsDto,
    description:
      'Alias de conveniencia idéntico a unidentifiedSales para interoperabilidad analítica.',
  })
  anonymousSales?: AnonymousSalesMetricsDto;

  @ApiPropertyOptional({
    type: CustomerRetentionMetadataDto,
    description:
      'Metadatos de auditoría y trazabilidad del motor de reglas analíticas.',
  })
  metadata?: CustomerRetentionMetadataDto;

  @ApiPropertyOptional({
    example: 188,
    description: 'Alias numérico retrocompatible para repeatBuyers.count.',
  })
  recurrentBuyers?: number;

  @ApiPropertyOptional({
    example: 530,
    description:
      'Alias numérico retrocompatible para totalIdentifiedCustomers.',
  })
  totalActiveCustomers?: number;
}
