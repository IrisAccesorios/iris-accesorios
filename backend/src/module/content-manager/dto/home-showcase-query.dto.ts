import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  DEFAULT_HOME_SHOWCASE_LIMIT,
  MAX_HOME_SHOWCASE_LIMIT,
} from '../constants/home-showcase.constants';

/**
 * DTO para parámetros de consulta (query params) de las vitrinas automáticas de Home.
 * Permite paginación desacoplada y configurable con límites de seguridad para el cliente.
 */
export class HomeShowcaseQueryDto {
  @ApiPropertyOptional({
    description: `Cantidad de productos a retornar para la sección de Home (máximo ${MAX_HOME_SHOWCASE_LIMIT})`,
    example: DEFAULT_HOME_SHOWCASE_LIMIT,
    default: DEFAULT_HOME_SHOWCASE_LIMIT,
    minimum: 1,
    maximum: MAX_HOME_SHOWCASE_LIMIT,
    type: Number,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El parámetro limit debe ser un número entero' })
  @Min(1, { message: 'El parámetro limit debe ser al menos 1' })
  @Max(MAX_HOME_SHOWCASE_LIMIT, {
    message: `El parámetro limit no puede exceder ${MAX_HOME_SHOWCASE_LIMIT}`,
  })
  limit: number = DEFAULT_HOME_SHOWCASE_LIMIT;
}
