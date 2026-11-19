import {
  IsOptional,
  IsString,
  IsArray,
  ValidateNested,
  IsInt,
  Min,
  IsUUID,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';

export class ReversePurchaseItemDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'ID del ítem de compra (SupplierPurchaseItem.id)',
  })
  @IsOptional()
  @IsUUID('4')
  supplierPurchaseItemId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'ID de la variante / detalle de inventario',
  })
  @IsOptional()
  @IsUUID('4')
  inventoryDetailId?: string;

  @ApiProperty({
    example: 5,
    description: 'Cantidad parcial a revertir o devolver al proveedor',
  })
  @IsInt()
  @Min(1)
  quantity!: number;

  @ApiPropertyOptional({
    description: 'Motivo o nota de la devolución parcial',
  })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class ReversePurchaseDto {
  @ApiPropertyOptional({
    description: 'Motivo general de anulación o nota de crédito',
  })
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional({
    type: () => [ReversePurchaseItemDto],
    description:
      'Líneas para devolución parcial a proveedor. Si se omite, se revierte la totalidad de la compra',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReversePurchaseItemDto)
  items?: ReversePurchaseItemDto[];

  @ApiPropertyOptional({
    description: 'Clave de idempotencia única para la reversión',
  })
  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

