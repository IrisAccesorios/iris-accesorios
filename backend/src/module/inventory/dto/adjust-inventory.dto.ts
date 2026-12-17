import {
  IsUUID,
  IsInt,
  IsEnum,
  IsOptional,
  IsString,
  IsNotEmpty,
  MinLength,
  MaxLength,
  NotEquals,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AdjustmentReason } from '../enums/adjustment-reason.enum';

export class AdjustInventoryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'ID de la sucursal objetivo (opcional si se infiere del detalle o token)',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'ID de la variante de producto (ProductVariantConfig.id)',
  })
  @IsOptional()
  @IsUUID('4')
  productVariantId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'ID del detalle físico de inventario (InventoryDetail.id)',
  })
  @IsOptional()
  @IsUUID('4')
  inventoryDetailId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'ID del producto en catálogo (opcional)',
  })
  @IsOptional()
  @IsUUID('4')
  productId?: string;

  @ApiProperty({
    example: -5,
    description:
      'Cantidad entera del ajuste (positivo = entrada/hallazgo, negativo = merma/daño). No puede ser 0.',
  })
  @IsInt({ message: 'La cantidad del ajuste debe ser un número entero' })
  @NotEquals(0, { message: 'La cantidad del ajuste no puede ser cero (0)' })
  quantity!: number;

  @ApiProperty({
    enum: AdjustmentReason,
    example: AdjustmentReason.DAMAGED,
    description: 'Motivo catalogado oficial del ajuste manual',
  })
  @IsEnum(AdjustmentReason, {
    message:
      'El motivo del ajuste debe pertenecer al catálogo oficial (DAMAGED, SHRINKAGE, COUNT_CORRECTION, FOUND, EXPIRED, INTERNAL_USE)',
  })
  @IsNotEmpty({ message: 'El motivo del ajuste es obligatorio' })
  reason!: AdjustmentReason;

  @ApiProperty({
    example:
      'Ajuste por producto dañado en estantería durante descarga de camión',
    description:
      'Justificación detallada del ajuste (mínimo 5 caracteres, máximo 255)',
  })
  @IsString()
  @IsNotEmpty({ message: 'La nota o justificación del ajuste es obligatoria' })
  @MinLength(5, {
    message: 'La justificación debe contener al menos 5 caracteres',
  })
  @MaxLength(255, {
    message: 'La justificación no puede exceder 255 caracteres',
  })
  notes!: string;

  @ApiPropertyOptional({
    example: 'idemp-adj-2026-10-01-uuid',
    description:
      'Clave de idempotencia única para prevenir ajustes duplicados ante reintentos de red',
  })
  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'ID del supervisor que autoriza el ajuste si supera el umbral estándar',
  })
  @IsOptional()
  @IsUUID('4')
  supervisorApprovedById?: string;
}
