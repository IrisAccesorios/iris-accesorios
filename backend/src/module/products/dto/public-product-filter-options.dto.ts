import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsInt, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class PublicProductFilterOptionsQueryDto {
  @ApiPropertyOptional({
    description:
      'Contexto de catálogo para determinar los grupos de filtros autorizados (a: marca/color/precio, b: material/color base/color detalle, c: marca/precio)',
    example: 'a',
  })
  @IsOptional()
  @IsString()
  catalogContext?: string;

  @ApiPropertyOptional({
    description:
      'Término de búsqueda para restringir las opciones a productos coincidentes',
    example: 'camisa',
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    description:
      'ID de categoría para filtrar las opciones disponibles dentro de una categoría',
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  categoryId?: number;
}

export class FilterOptionValueDto {
  @ApiProperty({
    description: 'Código o identificador técnico del valor de filtro',
    example: 'Nike',
  })
  code!: string;

  @ApiProperty({
    description: 'Etiqueta legible del valor de filtro',
    example: 'Nike',
  })
  label!: string;
}

export class FilterGroupDto {
  @ApiProperty({
    description: 'Clave técnica del grupo de filtro',
    example: 'brand',
  })
  key!: string;

  @ApiProperty({
    description: 'Etiqueta visual del grupo de filtro',
    example: 'Marca',
  })
  label!: string;

  @ApiProperty({
    description: 'Orden de aparición del grupo de filtro',
    example: 1,
  })
  order!: number;

  @ApiProperty({
    description: 'Indica si el grupo de filtro está habilitado',
    example: true,
  })
  enabled!: boolean;

  @ApiProperty({
    description: 'Lista de opciones o valores disponibles para este filtro',
    type: [FilterOptionValueDto],
  })
  values!: FilterOptionValueDto[];

  @ApiPropertyOptional({
    description: 'Precio mínimo vigente (solo para grupo price)',
    example: 10.0,
    nullable: true,
  })
  minPrice?: number | null;

  @ApiPropertyOptional({
    description: 'Precio máximo vigente (solo para grupo price)',
    example: 199.99,
    nullable: true,
  })
  maxPrice?: number | null;
}

export class PublicProductFilterOptionsResponseDto {
  @ApiProperty({
    description: 'Grupos de filtros disponibles estructurados según catálogo',
    type: [FilterGroupDto],
  })
  groups!: FilterGroupDto[];

  @ApiPropertyOptional({
    description:
      'Alias de compatibilidad para clientes que consumen data directamente',
    type: [FilterGroupDto],
  })
  data?: FilterGroupDto[];
}
