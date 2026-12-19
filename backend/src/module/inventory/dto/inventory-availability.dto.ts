import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsUUID,
  IsNotEmpty,
  IsOptional,
  IsInt,
  Min,
  IsDate,
} from 'class-validator';
import { Type } from 'class-transformer';

export class QueryInventoryAvailabilityDto {
  @ApiProperty({ description: 'UUID del producto maestro' })
  @IsUUID('4', { message: 'El productId debe ser un UUID v4 válido' })
  @IsNotEmpty({ message: 'El productId es obligatorio' })
  productId!: string;

  @ApiPropertyOptional({
    description: 'UUID de la variante (ProductVariantConfig)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El productVariantId debe ser un UUID v4 válido' })
  productVariantId?: string;

  @ApiPropertyOptional({
    description: 'Alias de productVariantId para compatibilidad',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El variantId debe ser un UUID v4 válido' })
  variantId?: string;

  @ApiPropertyOptional({
    description: 'UUID opcional de la sucursal o almacén',
  })
  @IsOptional()
  @IsUUID('4', {
    message: 'El branchId debe ser un UUID v4 válido si se proporciona',
  })
  branchId?: string | null;
}

export class CreateInventoryReservationDto {
  @ApiProperty({ description: 'UUID de la orden que respalda la reserva' })
  @IsUUID('4', { message: 'El orderId debe ser un UUID v4 válido' })
  @IsNotEmpty({ message: 'El orderId es obligatorio' })
  orderId!: string;

  @ApiProperty({ description: 'UUID del producto maestro' })
  @IsUUID('4', { message: 'El productId debe ser un UUID v4 válido' })
  @IsNotEmpty({ message: 'El productId es obligatorio' })
  productId!: string;

  @ApiPropertyOptional({
    description:
      'UUID de la variante específica a reservar (ProductVariantConfig)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El productVariantId debe ser un UUID v4 válido' })
  productVariantId?: string;

  @ApiPropertyOptional({
    description: 'Alias de productVariantId para compatibilidad',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El variantId debe ser un UUID v4 válido' })
  variantId?: string;

  @ApiProperty({
    description: 'Cantidad física a reservar (mayor a cero)',
    example: 2,
  })
  @IsInt({ message: 'La cantidad debe ser un número entero' })
  @Min(1, { message: 'La cantidad debe ser al menos 1 unidad' })
  quantity!: number;

  @ApiProperty({ description: 'Fecha y hora de expiración de la reserva' })
  @Type(() => Date)
  @IsDate({ message: 'expiresAt debe ser una fecha válida' })
  expiresAt!: Date;

  @ApiPropertyOptional({ description: 'UUID opcional de la sucursal' })
  @IsOptional()
  @IsUUID('4', { message: 'El branchId debe ser un UUID v4 válido' })
  branchId?: string | null;
}

export class InventoryAvailabilityResponseDto {
  @ApiProperty({ example: '8f7e2a90-3b4c-4d5e-8f9a-1b2c3d4e5f6a' })
  productId!: string;

  @ApiProperty({ example: '3a4b5c6d-7e8f-9a0b-1c2d-3e4f5a6b7c8d' })
  variantId!: string;

  @ApiPropertyOptional({ example: '3a4b5c6d-7e8f-9a0b-1c2d-3e4f5a6b7c8d' })
  productVariantId?: string;

  @ApiProperty({ example: '1c2d3e4f-5a6b-7c8d-9e0f-1a2b3c4d5e6f' })
  inventoryDetailId!: string;

  @ApiProperty({ example: 'SKU-SHIRT-M-RED' })
  sku!: string;

  @ApiProperty({ example: 'M' })
  size!: string;

  @ApiProperty({ example: '#FF0000' })
  color!: string;

  @ApiPropertyOptional({ example: null })
  branchId!: string | null;

  @ApiProperty({ description: 'Stock físico en almacén', example: 10 })
  physicalStock!: number;

  @ApiProperty({
    description: 'Unidades retenidas en reservas activas no expiradas',
    example: 2,
  })
  reservedStock!: number;

  @ApiProperty({
    description: 'Disponibilidad neta vendible = MAX(0, físico - reservas)',
    example: 8,
  })
  availableStock!: number;

  @ApiProperty({ example: true })
  isAvailable!: boolean;

  @ApiProperty({
    enum: ['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK'],
    example: 'IN_STOCK',
  })
  status!: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

  @ApiProperty({ example: '2026-10-27T11:00:00.000Z' })
  asOf!: string;
}
