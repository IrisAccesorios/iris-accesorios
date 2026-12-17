// src/purchases/dto/restock-new-variant.dto.ts
import {
  IsString,
  MinLength,
  MaxLength,
  IsInt,
  IsNumber,
  Min,
  IsOptional,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class RestockNewVariantDto {
  /** Nueva talla que no existe aún en el inventario */
  @ApiPropertyOptional({
    example: 'XL',
    description: 'Talla de la nueva variante',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  size?: string;

  /** Nuevo color en formato hexadecimal o nombre */
  @ApiPropertyOptional({
    example: '#000000',
    description: 'Color de la nueva variante',
  })
  @IsOptional()
  @IsString()
  color?: string;

  /** Atributo de material para catálogo de joyería */
  @ApiPropertyOptional({
    example: 'Gold',
    description: 'Material (catálogo B)',
  })
  @IsOptional()
  @IsString()
  material?: string;

  /** Atributo de color base para catálogo de joyería */
  @ApiPropertyOptional({
    example: '#FFD700',
    description: 'Color base (catálogo B)',
  })
  @IsOptional()
  @IsString()
  colorBase?: string;

  /** Atributo de color detalle para catálogo de joyería */
  @ApiPropertyOptional({
    example: 'Blanco',
    description: 'Color detalle (catálogo B)',
  })
  @IsOptional()
  @IsString()
  colorDetail?: string;

  @ApiProperty({
    example: 15,
    description: 'Cantidad comprada (entero positivo mayor a 0)',
  })
  @IsInt()
  @Min(1)
  quantity!: number;

  @ApiProperty({ example: 9.5, description: 'Costo unitario (decimal >= 0)' })
  @IsNumber()
  @Min(0)
  unitCost!: number;
}
