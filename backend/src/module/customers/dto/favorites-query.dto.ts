import {
  IsOptional,
  IsInt,
  Min,
  Max,
  IsUUID,
  IsBoolean,
  IsString,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class FavoritesQueryDto {
  @ApiPropertyOptional({
    example:
      'eyJjcmVhdGVkQXQiOiIyMDI2LTA4LTI1VDIwOjAwOjAwLjAwMFoiLCJpZCI6ImZhdi11dWlkLTEifQ',
    description:
      'Cursor opaco Base64URL para paginación estable keyset. Si se especifica, prevalece sobre page garantizando navegación sin omisiones ni duplicados ante cambios concurrentes.',
  })
  @IsOptional()
  @IsString({ message: 'El cursor debe ser un string válido' })
  cursor?: string;

  @ApiPropertyOptional({
    example: 1,
    description:
      'Número de página para paginación tradicional por offset (DEPRECADO: preferir cursor para paginación keyset determinista sin omisiones)',
    default: 1,
    deprecated: true,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La página debe ser un número entero' })
  @Min(1, { message: 'La página debe ser mayor o igual a 1' })
  page?: number = 1;

  @ApiPropertyOptional({
    example: 10,
    description:
      'Cantidad de elementos por página (por defecto: 10, máximo: 500)',
    default: 10,
    maximum: 500,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El límite debe ser un número entero' })
  @Min(1, { message: 'El límite debe ser mayor o igual a 1' })
  @Max(500, { message: 'El límite no puede exceder los 500 registros' })
  limit?: number = 10;

  @ApiPropertyOptional({
    example: 'b2c3d4e5-f6a7-4000-b000-ef1234567890',
    description:
      'ID de cliente para filtrar favoritos (ignorado en rutas privadas sin permiso administrativo para evitar IDOR)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El customerId debe ser un UUID v4 válido' })
  customerId?: string;

  @ApiPropertyOptional({
    example: '11111111-2222-3333-4444-555555555555',
    description:
      'ID de sucursal específica para evaluar disponibilidad y existencias de favoritos sin mezclar inventarios',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El branchId debe ser un UUID v4 válido' })
  branchId?: string;

  @ApiPropertyOptional({
    example: false,
    description:
      'Si es true, filtra de la respuesta los productos no comercializables o desactivados. Por defecto (false) se retornan todos los favoritos marcando los no comercializables con isDeactivated: true e inStock: false.',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  filterUnavailable?: boolean;
}
