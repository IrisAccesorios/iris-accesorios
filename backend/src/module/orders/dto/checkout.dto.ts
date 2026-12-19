import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import {
  IsEnum,
  IsUUID,
  IsOptional,
  IsBoolean,
  IsArray,
  ValidateNested,
  IsString,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsDefined,
  Min,
  Max,
  MinLength,
  MaxLength,
  ArrayNotEmpty,
  ArrayMaxSize,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CheckoutSource } from '../enums/checkout-source.enum';
import { DeliveryType } from '../enums/delivery-type.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { LegalAcceptanceItemDto } from '../../legal/dto/legal-acceptance.dto';
import {
  MAX_CHECKOUT_ITEM_QUANTITY,
  MAX_CHECKOUT_ITEMS_COUNT,
} from '../utils/checkout-payload-guard.util';

export class CheckoutItemDto {
  @ApiProperty({
    description: 'El UUID de la variante del producto',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @IsUUID()
  variantId!: string;

  @ApiProperty({
    description: `La cantidad a comprar (entero entre 1 y ${MAX_CHECKOUT_ITEM_QUANTITY})`,
    example: 2,
    minimum: 1,
    maximum: MAX_CHECKOUT_ITEM_QUANTITY,
  })
  @IsInt({ message: 'La cantidad debe ser un número entero' })
  @Min(1, { message: 'La cantidad debe ser al menos 1' })
  @Max(MAX_CHECKOUT_ITEM_QUANTITY, {
    message: `La cantidad máxima por ítem es ${MAX_CHECKOUT_ITEM_QUANTITY}`,
  })
  quantity!: number;

  @ApiProperty({
    description:
      'Precio de referencia del producto al agregarlo (opcional para control de fluctuaciones)',
    example: '10.00',
    required: false,
  })
  @IsOptional()
  @IsString()
  priceAtAdded?: string;
}

export class CheckoutContactDto {
  @ApiProperty({
    description: 'Nombre completo del comprador',
    example: 'Juan Pérez',
  })
  @IsString()
  @IsNotEmpty({ message: 'El nombre completo es obligatorio' })
  @MinLength(2, {
    message: 'El nombre completo debe tener al menos 2 caracteres',
  })
  @MaxLength(150, {
    message: 'El nombre completo no puede exceder 150 caracteres',
  })
  fullName!: string;

  @ApiProperty({
    description: 'Correo electrónico de contacto',
    example: 'juan.perez@example.com',
  })
  @IsEmail(
    {},
    { message: 'El correo electrónico debe ser una dirección válida' },
  )
  @MaxLength(150, {
    message: 'El correo electrónico no puede exceder 150 caracteres',
  })
  email!: string;

  @ApiProperty({
    description:
      'Número telefónico de contacto en El Salvador. Formatos admitidos: 8 dígitos locales consecutivos (71234567), 8 dígitos con espacio de presentación (7123 4567) o prefijo internacional +503 (+50371234567). El primer dígito local debe ser de 1 a 9. Se normaliza a formato canónico +503XXXXXXXX (11 caracteres).',
    example: '+50371234567',
  })
  @IsString()
  @IsNotEmpty({ message: 'El teléfono de contacto es obligatorio' })
  @MaxLength(25, { message: 'El teléfono de contacto no es válido' })
  phone!: string;

  @ApiProperty({
    description: 'Documento único de identidad (DUI) del comprador',
    example: '01234567-9',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(20, { message: 'El DUI no puede exceder 20 caracteres' })
  dui?: string;
}

export class CheckoutDeliveryDto {
  @ApiProperty({
    enum: DeliveryType,
    description: 'Tipo de entrega de la orden',
    example: DeliveryType.HOME_DELIVERY,
  })
  @IsEnum(DeliveryType)
  deliveryType!: DeliveryType;

  @ApiProperty({
    description: 'ID de departamento (obligatorio para entrega a domicilio)',
    example: 'SS',
    required: false,
  })
  @ValidateIf((o) => o.deliveryType === DeliveryType.HOME_DELIVERY)
  @IsString()
  @IsNotEmpty({
    message: 'El departamento es obligatorio para entrega a domicilio',
  })
  departmentId?: string;

  @ApiProperty({
    description: 'ID de distrito (obligatorio para entrega a domicilio)',
    example: 'SS-01',
    required: false,
  })
  @ValidateIf((o) => o.deliveryType === DeliveryType.HOME_DELIVERY)
  @IsString()
  @IsNotEmpty({
    message: 'El distrito es obligatorio para entrega a domicilio',
  })
  districtId?: string;

  @ApiProperty({
    description: 'Ciudad o municipio (obligatorio para entrega a domicilio)',
    example: 'San Salvador Centro',
    required: false,
  })
  @ValidateIf((o) => o.deliveryType === DeliveryType.HOME_DELIVERY)
  @IsString()
  @IsNotEmpty({ message: 'La ciudad es obligatoria para entrega a domicilio' })
  city?: string;

  @ApiProperty({
    description: 'Dirección exacta (obligatoria para entrega a domicilio)',
    example: 'Calle al Volcán, No. 12',
    required: false,
  })
  @ValidateIf((o) => o.deliveryType === DeliveryType.HOME_DELIVERY)
  @IsString()
  @IsNotEmpty({
    message: 'La dirección exacta es obligatoria para entrega a domicilio',
  })
  addressLine?: string;

  @ApiProperty({
    description: 'UUID de la sucursal (obligatorio para retiro en tienda)',
    example: '123e4567-e89b-12d3-a456-426614174888',
    required: false,
  })
  @ValidateIf((o) => o.deliveryType === DeliveryType.STORE_PICKUP)
  @IsNotEmpty({ message: 'branchId es obligatorio para retiro en tienda' })
  @IsUUID()
  branchId?: string;

  @ApiProperty({
    description:
      'Establecer esta dirección como predeterminada (solo para HOME_DELIVERY)',
    example: true,
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class CheckoutCardDto {
  @ApiProperty({
    description: 'Los últimos 4 dígitos de la tarjeta',
    example: '4321',
  })
  @IsString()
  cardLastFour!: string;

  @ApiProperty({
    description: 'La marca de la tarjeta (ej. Visa, Mastercard)',
    example: 'Visa',
  })
  @IsString()
  cardBrand!: string;

  @ApiProperty({
    description:
      'Token seguro de tarjeta del procesador (alternativo a datos de tarjeta)',
    example: 'tok_sandbox_12345',
    required: false,
  })
  @IsOptional()
  @IsString()
  cardToken?: string;

  @ApiProperty({
    description:
      'Flag para simular el resultado exitoso (true) o fallido (false) del pago con tarjeta',
    example: true,
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  simulateSuccess?: boolean;
}

export class CheckoutDto {
  @ApiProperty({
    enum: CheckoutSource,
    description: 'Origen del checkout (carrito o compra directa)',
    example: CheckoutSource.CART,
  })
  @IsEnum(CheckoutSource)
  source!: CheckoutSource;

  @ApiProperty({
    type: [CheckoutItemDto],
    description: 'Lista de ítems (obligatorio solo para BUY_NOW)',
    required: false,
  })
  @ValidateIf((o) => o.source === CheckoutSource.BUY_NOW)
  @IsArray()
  @ArrayNotEmpty({
    message: 'Los ítems son obligatorios cuando source es BUY_NOW',
  })
  @ArrayMaxSize(MAX_CHECKOUT_ITEMS_COUNT, {
    message: `No se permiten más de ${MAX_CHECKOUT_ITEMS_COUNT} ítems por orden`,
  })
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemDto)
  items?: CheckoutItemDto[];

  @ApiProperty({
    type: CheckoutContactDto,
    description: 'Información de contacto del comprador',
  })
  @IsDefined({ message: 'La información de contacto es obligatoria' })
  @ValidateNested()
  @Type(() => CheckoutContactDto)
  contact!: CheckoutContactDto;

  @ApiProperty({
    type: CheckoutDeliveryDto,
    description: 'Datos de envío o entrega',
  })
  @IsDefined({ message: 'Los datos de entrega son obligatorios' })
  @ValidateNested()
  @Type(() => CheckoutDeliveryDto)
  delivery!: CheckoutDeliveryDto;

  @ApiProperty({
    enum: PaymentMethod,
    description:
      'Método de pago de la orden (WOMPI o PAY_AT_STORE en STORE_PICKUP; CARD está deshabilitado y no se aceptan datos de tarjeta)',
    example: PaymentMethod.WOMPI,
  })
  @IsEnum(PaymentMethod, {
    message: 'Método de pago inválido para checkout Ecommerce',
  })
  paymentMethod!: PaymentMethod;

  @ApiProperty({
    description:
      'Indica si se debe guardar la dirección (solo para HOME_DELIVERY y usuario autenticado)',
    example: true,
    required: false,
  })
  @ValidateIf((o) => o.source === CheckoutSource.CART)
  @IsOptional()
  @IsBoolean()
  saveAddress?: boolean;

  @ApiPropertyOptional({
    description:
      'Aceptaciones obligatorias de Términos y Condiciones y Política de Privacidad vigentes (requerido para compradores invitados)',
    type: [LegalAcceptanceItemDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LegalAcceptanceItemDto)
  legalAcceptances?: LegalAcceptanceItemDto[];
}

export class CheckoutPreviewDto extends OmitType(CheckoutDto, [
  'paymentMethod',
] as const) {
  @ApiPropertyOptional({
    enum: PaymentMethod,
    description:
      'Método de pago opcional a validar en la previsualización (WOMPI o PAY_AT_STORE según modalidad; CARD está deshabilitado)',
    example: PaymentMethod.WOMPI,
  })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;
}
