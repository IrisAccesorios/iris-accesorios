// src/purchases/dto/create-purchase-variant.dto.ts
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

export class CreatePurchaseVariantDto {
  /** RN-004: Talla en catálogo A / C */
  @ApiPropertyOptional({
    example: 'L',
    description: 'Talla (ej: S, M, L, XL, 38, 40)',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  size?: string;

  /** RN-004: Color en formato #RRGGBB o nombre */
  @ApiPropertyOptional({
    example: '#FFFFFF',
    description: 'Color en formato hexadecimal #RRGGBB o nombre',
  })
  @IsOptional()
  @IsString()
  color?: string;

  /** Atributo específico para catálogo de joyería (B) */
  @ApiPropertyOptional({
    example: 'Gold',
    description: 'Material de la variante (catálogo B)',
  })
  @IsOptional()
  @IsString()
  material?: string;

  /** Atributo específico para catálogo de joyería (B) */
  @ApiPropertyOptional({
    example: '#FFD700',
    description: 'Color base de la variante (catálogo B)',
  })
  @IsOptional()
  @IsString()
  colorBase?: string;

  /** Atributo específico para catálogo de joyería (B) */
  @ApiPropertyOptional({
    example: 'Blanco',
    description: 'Color detalle de la variante (catálogo B)',
  })
  @IsOptional()
  @IsString()
  colorDetail?: string;

  /** Presentación de la variante */
  @ApiPropertyOptional({
    example: 'Pieza individual',
    description: 'Presentación de la variante',
  })
  @IsOptional()
  @IsString()
  presentation?: string;

  /** Modelo de variante */
  @ApiPropertyOptional({
    example: 'Mod-2026',
    description: 'Modelo de la variante',
  })
  @IsOptional()
  @IsString()
  model?: string;

  /** Campos sujetos a aprobación técnica (BE-IRISFIX-02) */
  @ApiPropertyOptional({
    example: 'Almacén Central',
    description: 'Destino físico de inventario',
  })
  @IsOptional()
  @IsString()
  destination?: string;

  @ApiPropertyOptional({
    example: 'FAC-2026-009',
    description: 'Número de factura de proveedor',
  })
  @IsOptional()
  @IsString()
  invoiceNumber?: string;

  @ApiPropertyOptional({
    example: '2027-12-31',
    description: 'Fecha de vencimiento de lote',
  })
  @IsOptional()
  @IsString()
  expirationDate?: string;

  /** RN-008: Entero positivo */
  @ApiProperty({
    example: 10,
    description: 'Cantidad comprada (entero positivo mayor a 0)',
  })
  @IsInt()
  @Min(1)
  quantity!: number;

  /** RN-009: Decimal no negativo */
  @ApiProperty({
    example: 20.0,
    description: 'Costo unitario de compra (decimal >= 0)',
  })
  @IsNumber()
  @Min(0)
  unitCost!: number;
}
