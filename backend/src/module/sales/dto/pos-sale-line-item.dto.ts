import {
  IsNotEmpty,
  IsEnum,
  IsUUID,
  IsOptional,
  IsInt,
  IsNumber,
  Min,
  IsString,
  MaxLength,
  Validate,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PosItemType } from '../enums/pos-item-type.enum';
import { IsPolymorphicPosLineItemConstraint } from '../validators/polymorphic-line-item.validator';

export class PosSaleLineItemDto {
  @ApiProperty({
    enum: PosItemType,
    example: PosItemType.PRODUCT,
    description: 'Tipo de línea de venta: PRODUCT o SERVICE',
  })
  @IsNotEmpty({ message: 'El tipo de ítem (itemType) es obligatorio' })
  @IsEnum(PosItemType, {
    message: 'El tipo de ítem debe ser PRODUCT o SERVICE',
  })
  itemType!: PosItemType;

  // --- Campos de PRODUCT ---
  @ApiPropertyOptional({
    description:
      'ID del producto en catálogo (Obligatorio para itemType PRODUCT)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El productId debe ser un UUID válido' })
  productId?: string;

  @ApiPropertyOptional({
    description: 'ID de la variante elegida (opcional para productos simples)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El variantId debe ser un UUID válido' })
  variantId?: string;

  // --- Campos de SERVICE ---
  @ApiPropertyOptional({
    description:
      'ID del servicio en catálogo maestro (Obligatorio para itemType SERVICE)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El serviceId debe ser un UUID válido' })
  serviceId?: string;

  @ApiPropertyOptional({
    example: 35.0,
    description:
      'Precio unitario cobrado (obligatorio para itemType SERVICE, no permitido para PRODUCT)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    {
      message:
        'El precio unitario (unitPrice) debe ser un número con máximo 2 decimales',
    },
  )
  @Min(0.01, { message: 'El precio unitario (unitPrice) debe ser mayor a 0' })
  unitPrice?: number;

  @ApiPropertyOptional({
    example: 'Revisión técnica de cabezal térmico',
    description:
      'Notas contextuales personalizadas para el servicio (máx 500 caracteres)',
  })
  @IsOptional()
  @IsString({ message: 'Las notas deben ser una cadena de texto' })
  @MaxLength(500, { message: 'Las notas no pueden superar los 500 caracteres' })
  notes?: string;

  // --- Cantidad compartida ---
  @ApiProperty({
    example: 1,
    description: 'Cantidad solicitada (entero positivo >= 1)',
  })
  @IsNotEmpty({ message: 'La cantidad es obligatoria' })
  @Type(() => Number)
  @IsInt({ message: 'La cantidad debe ser un número entero' })
  @Min(1, { message: 'La cantidad debe ser mayor o igual a 1' })
  quantity!: number;

  @Validate(IsPolymorphicPosLineItemConstraint)
  private readonly _polymorphicValid?: boolean;
}
