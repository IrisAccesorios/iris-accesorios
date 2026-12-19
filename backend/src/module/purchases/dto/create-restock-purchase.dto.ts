// src/purchases/dto/create-restock-purchase.dto.ts
import {
  IsUUID,
  IsOptional,
  IsString,
  IsDateString,
  IsArray,
  ValidateNested,
  IsBoolean,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RestockExistingVariantDto } from './restock-existing-variant.dto';
import { RestockNewVariantDto } from './restock-new-variant.dto';

export class CreateRestockPurchaseDto {
  /** RN-024 */
  @ApiProperty({ format: 'uuid', description: 'ID del proveedor activo' })
  @IsUUID('4')
  supplierId!: string;

  /** RN-025 */
  @ApiProperty({
    format: 'uuid',
    description: 'ID del inventario a reabastecer',
  })
  @IsUUID('4')
  inventoryId!: string;

  @ApiProperty({ example: '2026-08-16', description: 'Fecha de compra' })
  @IsDateString()
  purchaseDate!: string;

  @ApiPropertyOptional({
    example: 'https://storage.example.com/invoices/factura-002.pdf',
    nullable: true,
    description: 'URL de la factura digitalizada',
  })
  @IsOptional()
  @IsString()
  invoiceUrl?: string;

  @ApiPropertyOptional({
    description: 'Contexto de catálogo',
    example: 'a',
  })
  @IsOptional()
  @IsString()
  catalogContext?: string;

  @ApiPropertyOptional({
    description:
      'Indica si se autoriza la creación de nuevas variantes durante este reabastecimiento',
    example: true,
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  allowNewVariants?: boolean;

  /** Variantes que ya existen en el inventario (se actualiza su stock y costo) */
  @ApiPropertyOptional({ type: [RestockExistingVariantDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RestockExistingVariantDto)
  existingVariants?: RestockExistingVariantDto[];

  /** Nuevas tallas o colores que se agregan durante el reabastecimiento */
  @ApiPropertyOptional({ type: [RestockNewVariantDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RestockNewVariantDto)
  newVariants?: RestockNewVariantDto[];
}
