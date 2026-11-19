import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Clasificación de demanda comercial de producto (Análisis ABC / Pareto).
 * Permite categorizar el nivel de rotación de cada producto respecto al volumen total del período.
 */
export enum DemandCategory {
  HIGH = 'HIGH',
  MEDIUM = 'MEDIUM',
  LOW = 'LOW',
}

/**
 * Función utilitaria para clasificar la categoría de demanda de un producto
 * en función de su participación sobre el volumen total de unidades vendidas en el período:
 * - HIGH: >= 20.0% del volumen total de unidades vendidas.
 * - MEDIUM: >= 5.0% y < 20.0% del volumen total de unidades vendidas.
 * - LOW: < 5.0% del volumen total de unidades vendidas (o período sin ventas).
 */
export function calculateDemandCategory(
  unitsSold: number,
  totalUnitsSold: number,
): DemandCategory {
  if (!totalUnitsSold || totalUnitsSold <= 0 || unitsSold <= 0) {
    return DemandCategory.LOW;
  }
  const share = (unitsSold / totalUnitsSold) * 100;
  if (share >= 20) {
    return DemandCategory.HIGH;
  }
  if (share >= 5) {
    return DemandCategory.MEDIUM;
  }
  return DemandCategory.LOW;
}

/**
 * Información de la ventana temporal analizada para el ranking de productos.
 */
export class TopProductsPeriodDto {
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
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    nullable: true,
    description:
      'UUID de sucursal física si la consulta está filtrada por territorialidad; null si es consolidado global.',
  })
  branchId?: string | null;
}

/**
 * Resumen consolidado del ranking de productos más vendidos.
 */
export class TopProductsSummaryDto {
  @ApiProperty({
    example: 320,
    description:
      'Total de unidades netas vendidas acumuladas por los productos del ranking.',
  })
  totalUnitsSold!: number;

  @ApiProperty({
    example: '45280.00',
    description:
      'Ingreso neto total devengado por los productos del ranking formateado como cadena con precisión fija.',
  })
  totalNetSales!: string;

  @ApiProperty({
    example: 45280.0,
    description:
      'Ingreso neto total como valor numérico de punto flotante para consumo de librerías de gráficos.',
  })
  totalNetSalesNumber!: number;

  @ApiProperty({
    example: 5,
    description:
      'Cantidad de productos clasificados y devueltos en el ranking.',
  })
  productsCount!: number;
}

/**
 * Elemento individual proyectado en el ranking de productos más vendidos.
 * Proyecta únicamente campos autorizados sin fugar PII ni secretos internos (CWE-359).
 */
export class TopProductItemResponseDto {
  @ApiProperty({
    example: '8f3b1b9e-6479-4d6f-871d-289568b209a1',
    description:
      'UUID inmutable del producto maestro en el catálogo (POL-CAT-02).',
  })
  productId!: string;

  @ApiPropertyOptional({
    example: 'SKU-SMART-001',
    nullable: true,
    description: 'Código SKU representativo de la variante o producto base.',
  })
  sku?: string | null;

  @ApiProperty({
    example: 'Smartphone X Pro 128GB',
    description: 'Nombre comercial consolidado del producto (POL-CAT-03).',
  })
  name!: string;

  @ApiProperty({
    example: 'Smartphone X Pro 128GB',
    description: 'Alias de compatibilidad para el nombre de producto.',
  })
  productName!: string;

  @ApiProperty({
    example: 85,
    description:
      'Cantidad neta de unidades vendidas (capturadas menos reembolsadas).',
  })
  unitsSold!: number;

  @ApiProperty({
    example: 85,
    description:
      'Alias semántico de cantidad neta de unidades vendidas (netQuantity).',
  })
  netQuantity!: number;

  @ApiProperty({
    example: '13455.00',
    description:
      'Ingresos netos devengados formateados como cadena con precisión fija (2 decimales).',
  })
  netSales!: string;

  @ApiProperty({
    example: 13455.0,
    description:
      'Ingresos netos devengados como número de punto flotante para gráficos en frontend.',
  })
  revenueGenerated!: number;

  @ApiProperty({
    example: 42,
    description:
      'Existencias vivas disponibles en almacén (0 si el producto fue eliminado lógicamente, POL-CAT-04/05).',
  })
  currentStock!: number;

  @ApiPropertyOptional({
    example: 26.56,
    nullable: true,
    description:
      'Porcentaje de participación sobre el total de unidades vendidas del ranking.',
  })
  volumeShare?: number | null;

  @ApiPropertyOptional({
    example: '26.56%',
    description:
      'Representación textual formateada del porcentaje de volumen ("0.00%" si no hay ventas).',
  })
  volumeShareFormatted?: string;

  @ApiPropertyOptional({
    example: 29.72,
    nullable: true,
    description:
      'Porcentaje de contribución sobre el total de ingresos netos del ranking.',
  })
  contributionPercentage?: number | null;

  @ApiPropertyOptional({
    example: '29.72%',
    description:
      'Representación textual formateada de la contribución en ingresos ("0.00%" si no hay ventas).',
  })
  contributionPercentageFormatted?: string;

  @ApiPropertyOptional({
    enum: DemandCategory,
    example: DemandCategory.HIGH,
    description:
      'Clasificación analítica de la demanda (HIGH >=20%, MEDIUM >=5%, LOW <5%).',
  })
  demandCategory?: DemandCategory;
}

/**
 * DTO de respuesta para el ranking de productos más vendidos (Top Products).
 */
export class TopProductsResponseDto {
  @ApiProperty({ type: TopProductsPeriodDto })
  period!: TopProductsPeriodDto;

  @ApiProperty({ type: TopProductsSummaryDto })
  summary!: TopProductsSummaryDto;

  @ApiProperty({
    type: [TopProductItemResponseDto],
    description:
      'Lista ordenada de productos según criterio determinista: netQuantity DESC, netSales DESC, productId ASC.',
  })
  products!: TopProductItemResponseDto[];

  @ApiProperty({
    example: false,
    description:
      'Indica si el período consultado carece totalmente de ventas de productos.',
  })
  isPeriodEmpty!: boolean;
}
