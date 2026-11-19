import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsEnum, IsUUID, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';
import {
  DashboardGranularity,
  ComparisonType,
  SalesChannel,
} from '../enums/dashboard.enums';
import { DashboardPeriodQueryDto } from './dashboard-period-query.dto';

/**
 * DTO de entrada para consultas analíticas del Dashboard.
 *
 * BLINDAJE DE SEGURIDAD (Application Security & Anti-DoS):
 * 1. Validación estricta con whitelist y tipos declarados.
 * 2. Restricción de parámetros de conteo y paginación con topes máximos (limit, pageSize <= 50)
 *    para mitigar ataques de denegación de servicio por agotamiento de memoria o CPU (CWE-400 / OWASP API4:2023).
 * 3. Sanitización de UUID de sucursal contra inyecciones y caracteres inválidos.
 */
export class GetDashboardQueryDto extends DashboardPeriodQueryDto {
  @ApiPropertyOptional({
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    description:
      'Filtro opcional por UUID v4 de sucursal física. Debe cumplir con el formato canónico UUID.',
  })
  @IsOptional()
  @IsUUID('4', {
    message: 'branchId debe ser un identificador UUID versión 4 válido',
  })
  branchId?: string;

  @ApiPropertyOptional({
    enum: SalesChannel,
    description: 'Filtro opcional por canal de venta (POS, ONLINE, UNKNOWN)',
  })
  @IsOptional()
  @IsEnum(SalesChannel, {
    message: 'channel debe ser un valor válido: POS, ONLINE o UNKNOWN',
  })
  channel?: SalesChannel;

  @ApiPropertyOptional({
    enum: DashboardGranularity,
    description:
      'Frecuencia opcional. Si se omite: TODAY=HOUR, WEEK=DAY, MONTH=WEEK, YEAR=MONTH; CUSTOM=WEEK.',
  })
  @IsOptional()
  @IsEnum(DashboardGranularity, {
    message: 'granularity debe ser un valor válido: HOUR, DAY, WEEK o MONTH',
  })
  granularity?: DashboardGranularity;

  @ApiPropertyOptional({
    enum: ComparisonType,
    default: ComparisonType.LIKE_FOR_LIKE,
    description:
      'Modalidad de cálculo para la variación porcentual de períodos anteriores',
  })
  @IsOptional()
  @IsEnum(ComparisonType, {
    message:
      'comparisonPeriod debe ser un valor válido: LIKE_FOR_LIKE o PREVIOUS_PERIOD',
  })
  comparisonPeriod?: ComparisonType = ComparisonType.LIKE_FOR_LIKE;

  @ApiPropertyOptional({
    example: 5,
    default: 5,
    minimum: 1,
    maximum: 50,
    description:
      'Cantidad máxima de registros a retornar en rankings (tope de seguridad anti-DoS: 50)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit debe ser un número entero' })
  @Min(1, { message: 'limit no puede ser menor a 1' })
  @Max(50, {
    message:
      'limit no puede exceder el límite máximo de 50 registros por consulta (prevención de DoS)',
  })
  limit?: number = 5;

  @ApiPropertyOptional({
    example: 1,
    default: 1,
    minimum: 1,
    maximum: 1000,
    description: 'Número de página para consultas paginadas',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page debe ser un número entero' })
  @Min(1, { message: 'page no puede ser menor a 1' })
  @Max(1000, { message: 'page no puede exceder el valor máximo de 1000' })
  page?: number = 1;

  @ApiPropertyOptional({
    example: 10,
    default: 10,
    minimum: 1,
    maximum: 50,
    description:
      'Cantidad de registros por página para resultados tabulares (tope anti-DoS: 50)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'pageSize debe ser un número entero' })
  @Min(1, { message: 'pageSize no puede ser menor a 1' })
  @Max(50, {
    message:
      'pageSize no puede exceder el límite máximo de 50 registros por consulta (prevención de DoS)',
  })
  pageSize?: number = 10;

  @ApiPropertyOptional({
    example: 1,
    default: 1,
    minimum: 1,
    description:
      'Número de página opcional para la sección paginada de inventario',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'inventoryPage debe ser un número entero' })
  @Min(1, { message: 'inventoryPage no puede ser menor a 1' })
  inventoryPage?: number;

  @ApiPropertyOptional({
    example: 20,
    default: 20,
    minimum: 1,
    maximum: 100,
    description:
      'Cantidad de registros por página para la sección de inventario (tope anti-DoS: 100)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'inventoryPageSize debe ser un número entero' })
  @Min(1, { message: 'inventoryPageSize no puede ser menor a 1' })
  @Max(100, { message: 'inventoryPageSize no puede exceder 100' })
  inventoryPageSize?: number;
}
