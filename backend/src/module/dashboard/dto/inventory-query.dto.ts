import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsInt, Min, Max, IsUUID } from 'class-validator';
import { Transform } from 'class-transformer';

/**
 * DTO de consulta para el listado paginado del estado de inventario con semáforo US-53.
 *
 * BLINDAJE DE SEGURIDAD (Application Security & Anti-DoS):
 * 1. Paginación estricta (page >= 1, pageSize entre 1 y 100, default 20) para prevenir agotamiento de recursos.
 * 2. Sanitización y validación estricta de UUID v4 para branchId.
 */
export class InventoryQueryDto {
  @ApiPropertyOptional({
    example: 1,
    default: 1,
    minimum: 1,
    description:
      'Número de página a consultar (1-indexado). Predeterminado: 1.',
  })
  @IsOptional()
  @Transform(
    ({ value }) => {
      if (value === undefined || value === null || value === '') return 1;
      const parsed =
        typeof value === 'number' ? value : parseInt(String(value), 10);
      return isNaN(parsed) ? value : parsed;
    },
    { toClassOnly: true },
  )
  @IsInt({ message: 'page debe ser un número entero' })
  @Min(1, { message: 'page no puede ser menor a 1' })
  page?: number = 1;

  @ApiPropertyOptional({
    example: 20,
    default: 20,
    minimum: 1,
    maximum: 100,
    description:
      'Cantidad de registros por página (mínimo: 1, máximo: 100, predeterminado: 20). Tope de seguridad anti-DoS.',
  })
  @IsOptional()
  @Transform(
    ({ value }) => {
      if (value === undefined || value === null || value === '') return 20;
      const parsed =
        typeof value === 'number' ? value : parseInt(String(value), 10);
      return isNaN(parsed) ? value : parsed;
    },
    { toClassOnly: true },
  )
  @IsInt({ message: 'pageSize debe ser un número entero' })
  @Min(1, { message: 'pageSize no puede ser menor a 1' })
  @Max(100, {
    message:
      'pageSize no puede exceder el límite máximo de 100 registros por consulta (prevención de DoS)',
  })
  pageSize?: number = 20;

  @ApiPropertyOptional({
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    description:
      'Filtro opcional por UUID v4 de sucursal física. Si el usuario no es ADMIN/SUPERADMIN, debe coincidir con su sucursal autorizada.',
  })
  @IsOptional()
  @IsUUID('4', {
    message: 'branchId debe ser un identificador UUID versión 4 válido',
  })
  branchId?: string;
}
