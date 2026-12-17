import {
  IsNotEmpty,
  IsArray,
  ValidateNested,
  ArrayMinSize,
  IsOptional,
  IsUUID,
  IsNumber,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PosSaleLineItemDto } from './pos-sale-line-item.dto';

export class CreatePosSaleDto {
  @ApiPropertyOptional({ description: 'ID de la sucursal emisora (opcional)' })
  @IsOptional()
  @IsUUID('4', { message: 'El branchId debe ser un UUIDv4 válido' })
  branchId?: string;

  @ApiPropertyOptional({ description: 'ID del cliente registrado (opcional)' })
  @IsOptional()
  @IsUUID('4', { message: 'El customerId debe ser un UUIDv4 válido' })
  customerId?: string;

  @ApiPropertyOptional({
    example: 10,
    description: 'Porcentaje de descuento global (0 a 100)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber(
    {},
    { message: 'El porcentaje de descuento debe ser un número válido' },
  )
  @Min(0, { message: 'El porcentaje de descuento debe ser mayor o igual a 0' })
  @Max(100, {
    message: 'El porcentaje de descuento no puede ser superior a 100',
  })
  discountPercentage?: number;

  @ApiProperty({
    type: [PosSaleLineItemDto],
    description: 'Listado de líneas de venta (productos y/o servicios)',
  })
  @IsNotEmpty({ message: 'Las líneas de venta son obligatorias' })
  @IsArray({ message: 'Las líneas de venta deben ser un arreglo' })
  @ArrayMinSize(1, { message: 'La venta debe contener al menos un ítem' })
  @ValidateNested({ each: true })
  @Type(() => PosSaleLineItemDto)
  items!: PosSaleLineItemDto[];
}
