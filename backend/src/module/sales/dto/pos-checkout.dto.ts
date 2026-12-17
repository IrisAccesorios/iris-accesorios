import {
  IsNotEmpty,
  IsDefined,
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
import { Type, Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PosSaleLineItemDto } from './pos-sale-line-item.dto';
import { PosPaymentMethod } from '../enums/pos-payment-method.enum';
import { DteType } from '../enums/dte-type.enum';

function parseStrictMonetaryAmount(value: unknown): unknown {
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return '';
    }
    if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
      return value;
    }
    const decimalPart = trimmed.split('.')[1];
    if (decimalPart && decimalPart.length > 2) {
      return value;
    }
    return Number(trimmed);
  }
  return value;
}

export class PosCheckoutDto {
  @ApiPropertyOptional({ description: 'ID de la sucursal emisora (opcional)' })
  @IsOptional()
  @IsUUID('4', { message: 'El branchId debe ser un UUIDv4 válido' })
  branchId?: string;

  @ApiPropertyOptional({
    description:
      'ID del cliente registrado (Obligatorio para dteType 03 - Crédito Fiscal)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El customerId debe ser un UUIDv4 válido' })
  customerId?: string;

  @ApiPropertyOptional({
    enum: DteType,
    example: DteType.FACTURA,
    description:
      'Código DTE técnico de 2 dígitos del Ministerio de Hacienda (01: Factura, 03: CCF)',
  })
  @IsOptional()
  @IsEnum(DteType, {
    message:
      'El dteType debe ser un código DTE válido del Ministerio de Hacienda (01: Factura, 03: CCF)',
  })
  dteType?: DteType;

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
    enum: PosPaymentMethod,
    example: PosPaymentMethod.CASH,
    description:
      'Método de pago único permitido: CASH, CARD o TRANSFER (no admite arreglos ni pagos mixtos)',
  })
  @IsNotEmpty({ message: 'El método de pago (paymentMethod) es obligatorio' })
  @IsString({
    message:
      'El método de pago debe ser una cadena única válida (CASH, CARD o TRANSFER)',
  })
  @IsEnum(PosPaymentMethod, {
    message: 'El método de pago debe ser CASH, CARD o TRANSFER',
  })
  paymentMethod!: PosPaymentMethod;

  @ApiPropertyOptional({
    example: 50.0,
    description:
      'Monto recibido entregado por el cliente (Obligatorio en efectivo CASH, positivo, máximo 2 decimales). Ignorado para CARD y TRANSFER.',
  })
  @ValidateIf((o) => o.paymentMethod === PosPaymentMethod.CASH)
  @Transform(({ value }) => parseStrictMonetaryAmount(value))
  @IsDefined({
    message:
      'El monto recibido (amountReceived) es obligatorio para pagos en efectivo (CASH)',
  })
  @IsNotEmpty({
    message:
      'El monto recibido (amountReceived) no puede estar vacío para pagos en efectivo (CASH)',
  })
  @IsNumber(
    { allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 },
    {
      message:
        'El monto recibido debe ser un número finito válido con máximo 2 decimales',
    },
  )
  @Min(0.01, { message: 'El monto recibido debe ser mayor a 0' })
  @Max(99999999.99, {
    message: 'El monto recibido excede el rango máximo permitido (99999999.99)',
  })
  amountReceived?: number;

  @ApiPropertyOptional({
    example: 'REF-987654',
    description: 'Número de comprobante o referencia bancaria (TRANSFER/CARD)',
  })
  @IsOptional()
  @IsString({ message: 'El número de referencia debe ser una cadena de texto' })
  referenceNumber?: string;

  @ApiPropertyOptional({
    example: '4242',
    description: 'Últimos 4 dígitos de la tarjeta (PCI-DSS compliant)',
  })
  @IsOptional()
  @IsString({ message: 'cardLastFour debe ser una cadena de texto' })
  @Matches(/^\d{4}$/, {
    message: 'cardLastFour debe contener exactamente 4 dígitos numéricos',
  })
  cardLastFour?: string;

  @ApiPropertyOptional({
    example: 'VISA',
    description: 'Marca de la tarjeta (VISA, MASTERCARD)',
  })
  @IsOptional()
  @IsString({ message: 'La marca de la tarjeta debe ser una cadena de texto' })
  cardBrand?: string;

  @ApiPropertyOptional({
    example: 'AUTH-123456',
    description: 'Código de autorización de voucher POS',
  })
  @IsOptional()
  @IsString({
    message: 'El código de autorización debe ser una cadena de texto',
  })
  authCode?: string;

  @ApiProperty({
    type: [PosSaleLineItemDto],
    description: 'Listado de líneas polimórficas de venta (PRODUCT o SERVICE)',
  })
  @IsNotEmpty({ message: 'Las líneas de venta son obligatorias' })
  @IsArray({ message: 'Las líneas de venta deben ser un arreglo' })
  @ArrayMinSize(1, {
    message: 'El checkout debe contener al menos una línea de ítem',
  })
  @ValidateNested({ each: true })
  @Type(() => PosSaleLineItemDto)
  items!: PosSaleLineItemDto[];
}
