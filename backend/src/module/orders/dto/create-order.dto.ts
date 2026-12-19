import {
  IsString,
  IsOptional,
  IsArray,
  ValidateNested,
  IsUUID,
  IsEmail,
  IsEnum,
  ArrayNotEmpty,
  IsInt,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { DeliveryMethod } from '../enums/delivery-method.enum';

export class CreateOrderItemDto {
  @IsUUID('4', { message: 'El productId debe ser un UUID v4 válido' })
  productId: string;

  @IsInt({ message: 'La cantidad debe ser un número entero' })
  @Min(1, { message: 'La cantidad mínima por ítem es 1' })
  quantity: number;

  @IsOptional()
  @IsString()
  size?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsString()
  sku?: string;
}

export class CreateGuestCustomerDto {
  @IsEmail(
    {},
    { message: 'El correo electrónico del cliente invitado debe ser válido' },
  )
  email: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  phone?: string;
}

export class CreateOrderDeliveryDto {
  @IsOptional()
  @IsString()
  trackingNumber?: string;

  @IsOptional()
  @IsString()
  estimatedDeliveryDate?: string;

  @IsOptional()
  @IsUUID('4', { message: 'El branchId debe ser un UUID v4 válido' })
  branchId?: string;

  @IsOptional()
  @IsString()
  department?: string;

  @IsOptional()
  @IsString()
  district?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  addressLine?: string;
}

export class CreateOrderDto {
  @IsOptional()
  @IsUUID('4', { message: 'El customerId debe ser un UUID v4 válido' })
  customerId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateGuestCustomerDto)
  guestCustomer?: CreateGuestCustomerDto;

  @IsOptional()
  @IsEmail({}, { message: 'El correo electrónico debe ser válido' })
  customerEmail?: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  customerPhone?: string;

  @IsOptional()
  @IsEnum(DeliveryMethod, {
    message: 'El método de entrega debe ser HOME_DELIVERY o PICKUP',
  })
  deliveryMethod?: DeliveryMethod;

  @IsOptional()
  @IsUUID('4', { message: 'El branchId debe ser un UUID v4 válido' })
  branchId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateOrderDeliveryDto)
  delivery?: CreateOrderDeliveryDto;

  @IsArray({ message: 'Los ítems de la orden deben enviarse como un arreglo' })
  @ArrayNotEmpty({ message: 'La orden debe contener al menos un ítem' })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items: CreateOrderItemDto[];
}
