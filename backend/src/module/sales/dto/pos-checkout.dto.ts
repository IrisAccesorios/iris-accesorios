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
  IsEnum,
  IsString,
  ValidateIf,
  Matches,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PosSaleLineItemDto } from './pos-sale-line-item.dto';
import { PosPaymentMethod } from '../enums/pos-payment-method.enum';
import { DteType } from '../enums/dte-type.enum';

export class PosCheckoutDto {
  @ApiPropertyOptional({ description: 'ID de la sucursal emisora (opcional)' })
  @IsOptional()
  @IsUUID('4', { message: 'El branchId debe ser un UUIDv4 válido' })
  branchId?: string;

  @ApiPropertyOptional({ description: 'ID del cliente registrado (Obligatorio para dteType 03 - Crédito Fiscal)' })
  @IsOptional()
  @IsUUID('4', { message: 'El customerId debe ser un UUIDv4 válido' })
  customerId?: string;

  @ApiPropertyOptional({
    enum: DteType,
    example: DteType.FACTURA,
    description: 'Código DTE técnico de 2 dígitos del Ministerio de Hacienda (01: Factura, 03: CCF)',
  })
  @IsOptional()
  @IsEnum(DteType, { message: 'El dteType debe ser un código DTE válido del Ministerio de Hacienda (01: Factura, 03: CCF)' })
  dteType?: DteType;

  @ApiPropertyOptional({ example: 10, description: 'Porcentaje de descuento global (0 a 100)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'El porcentaje de descuento debe ser un número válido' })
  @Min(0, { message: 'El porcentaje de descuento debe ser mayor o igual a 0' })
  @Max(100, { message: 'El porcentaje de descuento no puede ser superior a 100' })
  discountPercentage?: number;

  @ApiProperty({
    enum: PosPaymentMethod,
    example: PosPaymentMethod.CASH,
    description: 'Método de pago: CASH, CARD o TRANSFER',
  })
  @IsNotEmpty({ message: 'El método de pago (paymentMethod) es obligatorio' })
  @IsEnum(PosPaymentMethod, { message: 'El método de pago debe ser CASH, CARD o TRANSFER' })
  paymentMethod!: PosPaymentMethod;

  @ApiPropertyOptional({
    example: 50.0,
    description: 'Monto recibido entregado por el cliente (Obligatorio en efectivo CASH)',
  })
  @ValidateIf((o) => o.paymentMethod === PosPaymentMethod.CASH)
  @IsNotEmpty({ message: 'El monto recibido (amountReceived) es obligatorio para pagos en efectivo (CASH)' })
  @Type(() => Number)
  @IsNumber({}, { message: 'El monto recibido debe ser un número válido' })
  @Min(0.01, { message: 'El monto recibido debe ser mayor a 0' })
  amountReceived?: number;

  @ApiPropertyOptional({ example: 'REF-987654', description: 'Número de comprobante o referencia bancaria (TRANSFER/CARD)' })
  @IsOptional()
  @IsString({ message: 'El número de referencia debe ser una cadena de texto' })
  referenceNumber?: string;

  @ApiPropertyOptional({ example: '4242', description: 'Últimos 4 dígitos de la tarjeta (PCI-DSS compliant)' })
  @IsOptional()
  @IsString({ message: 'cardLastFour debe ser una cadena de texto' })
  @Matches(/^\d{4}$/, { message: 'cardLastFour debe contener exactamente 4 dígitos numéricos' })
  cardLastFour?: string;

  @ApiPropertyOptional({ example: 'VISA', description: 'Marca de la tarjeta (VISA, MASTERCARD)' })
  @IsOptional()
  @IsString({ message: 'La marca de la tarjeta debe ser una cadena de texto' })
  cardBrand?: string;

  @ApiPropertyOptional({ example: 'AUTH-123456', description: 'Código de autorización de voucher POS' })
  @IsOptional()
  @IsString({ message: 'El código de autorización debe ser una cadena de texto' })
  authCode?: string;

  @ApiProperty({
    type: [PosSaleLineItemDto],
    description: 'Listado de líneas polimórficas de venta (PRODUCT o SERVICE)',
  })
  @IsNotEmpty({ message: 'Las líneas de venta son obligatorias' })
  @IsArray({ message: 'Las líneas de venta deben ser un arreglo' })
  @ArrayMinSize(1, { message: 'El checkout debe contener al menos una línea de ítem' })
  @ValidateNested({ each: true })
  @Type(() => PosSaleLineItemDto)
  items!: PosSaleLineItemDto[];
}
