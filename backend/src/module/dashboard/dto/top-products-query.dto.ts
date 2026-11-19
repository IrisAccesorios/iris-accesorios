import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsInt, Min, Max, IsUUID } from 'class-validator';
import { Transform } from 'class-transformer';
import { DashboardPeriodQueryDto } from './dashboard-period-query.dto';

/**
 * DTO de entrada para la consulta del ranking de productos más vendidos (Top Products).
 *
 * BLINDAJE DE SEGURIDAD Y APLICACIÓN DE POLÍTICAS (OWASP API4:2023 & CWE-400):
 * 1. Restricción estricta de límites (limit entre 1 y 50, valor por defecto: 5)
 *    para mitigar ataques de denegación de servicio por agotamiento de memoria o CPU.
 * 2. Sanitización y validación estricta de UUID v4 para sucursales (branchId).
 * 3. Herencia íntegra de validaciones de calendario gregoriano y consistencia temporal
 *    provistas por DashboardPeriodQueryDto (período predefinido vs CUSTOM, no-inversión y máx 366 días).
 */
export class TopProductsQueryDto extends DashboardPeriodQueryDto {
  @ApiPropertyOptional({
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    description:
      'Filtro opcional por UUID v4 de sucursal física para aislamiento territorial multi-tenant. Si el usuario no es ADMIN/SUPERADMIN, debe coincidir con su sucursal autorizada.',
  })
  @IsOptional()
  @IsUUID('4', {
    message: 'branchId debe ser un identificador UUID versión 4 válido',
  })
  branchId?: string;

  @ApiPropertyOptional({
    example: 5,
    default: 5,
    minimum: 1,
    maximum: 50,
    description:
      'Cantidad máxima de productos a retornar en el ranking (predeterminado: 5, tope de seguridad anti-DoS: 50).',
  })
  @IsOptional()
  @Transform(
    ({ value }) => {
      if (value === undefined || value === null || value === '') {
        return 5;
      }
      const parsed =
        typeof value === 'number' ? value : parseInt(String(value), 10);
      return isNaN(parsed) ? value : parsed;
    },
    { toClassOnly: true },
  )
  @IsInt({ message: 'limit debe ser un número entero' })
  @Min(1, { message: 'limit no puede ser menor a 1' })
  @Max(50, {
    message:
      'limit no puede exceder el límite máximo de 50 registros por consulta (prevención de DoS)',
  })
  limit?: number = 5;
}
