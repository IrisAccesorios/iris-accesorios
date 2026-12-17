// src/purchases/dto/create-new-product-purchase.dto.ts
import {
  IsUUID,
  IsString,
  MinLength,
  MaxLength,
  IsOptional,
  IsUrl,
  IsArray,
  ArrayMinSize,
  ValidateNested,
  IsDateString,
  IsEnum,
  IsInt,
  IsPositive,
} from 'class-validator';

import { Type, Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CreatePurchaseVariantDto } from './create-purchase-variant.dto';
import { ProductGender } from '../enums/product-gender.enum';

export class CreateNewProductPurchaseDto {
  /** RN-024 */
  @ApiProperty({ format: 'uuid', description: 'ID del proveedor activo' })
  @IsUUID('4')
  supplierId!: string;

  @ApiProperty({ example: '2026-08-16', description: 'Fecha de la compra' })
  @IsDateString()
  purchaseDate!: string;

  @ApiProperty({
    example: 'Camisa Oxford',
    description: 'Nombre comercial del producto',
  })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  productName!: string;

  @ApiProperty({ example: 1, description: 'ID numérico de la categoría' })
  @Transform(({ value }) => parseInt(value, 10))
  @IsInt()
  @IsPositive()
  categoryId!: number;

  @ApiProperty({ example: 'Zara', description: 'Marca del producto' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  brand!: string;

  @ApiPropertyOptional({
    enum: ProductGender,
    nullable: true,
    description: 'Género del producto (no aplica para catálogo de joyería)',
  })
  @IsOptional()
  @IsEnum(ProductGender)
  gender?: ProductGender | null;

  @ApiPropertyOptional({
    description:
      'Contexto de catálogo (a: indumentaria, b: joyería, c: general)',
    example: 'a',
  })
  @IsOptional()
  @IsString()
  catalogContext?: string;

  @ApiPropertyOptional({ example: 'https://cdn.erp.com/images/camisa.jpg' })
  @IsOptional()
  @IsUrl()
  mainImageUrl?: string;

  /** RN-021: la URL proviene de POST /purchases/upload-invoice */
  @ApiPropertyOptional({
    example: 'https://cdn.erp.com/invoices/inv-001.pdf',
    nullable: true,
    description: 'URL de factura almacenada (opcional)',
  })
  @IsOptional()
  @IsString()
  invoiceUrl?: string | null;

  /** RN-026: mínimo 1 variante */
  @ApiProperty({
    type: [CreatePurchaseVariantDto],
    description: 'Listado de variantes con cantidades y costos unitarios',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseVariantDto)
  variants!: CreatePurchaseVariantDto[];
}
