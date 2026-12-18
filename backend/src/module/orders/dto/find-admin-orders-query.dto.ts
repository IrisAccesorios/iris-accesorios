import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { OrderStatus } from '../enums/order-status.enum';

export const ADMIN_ORDER_CHANNELS = ['ECOMMERCE', 'POS'] as const;
export type AdminOrderChannel = (typeof ADMIN_ORDER_CHANNELS)[number];

export const ADMIN_ORDER_DELIVERY_TYPES = [
  'HOME_DELIVERY',
  'STORE_PICKUP',
  'PICKUP',
  'IN_PERSON_PICKUP',
  'IN_STORE',
  'POS',
] as const;
export type AdminOrderDeliveryTypeFilter =
  (typeof ADMIN_ORDER_DELIVERY_TYPES)[number];

export const ADMIN_ORDER_QUERY_STATUSES = [
  ...Object.values(OrderStatus),
  'COMPLETED',
] as const;

export class FindAdminOrdersQueryDto {
  @ApiPropertyOptional({
    description: 'Filtrar por canal de venta (ECOMMERCE o POS)',
    enum: ADMIN_ORDER_CHANNELS,
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsIn(ADMIN_ORDER_CHANNELS, {
    message: 'El canal debe ser ECOMMERCE o POS',
  })
  channel?: AdminOrderChannel;

  @ApiPropertyOptional({
    description:
      'Filtrar por tipo de entrega (HOME_DELIVERY, STORE_PICKUP, PICKUP, IN_PERSON_PICKUP, IN_STORE, POS)',
    enum: ADMIN_ORDER_DELIVERY_TYPES,
    example: 'HOME_DELIVERY',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsIn(ADMIN_ORDER_DELIVERY_TYPES, {
    message:
      'El tipo de entrega debe ser HOME_DELIVERY, STORE_PICKUP, PICKUP, IN_PERSON_PICKUP, IN_STORE o POS',
  })
  deliveryType?: AdminOrderDeliveryTypeFilter;

  @ApiPropertyOptional({
    description:
      'Búsqueda por referencia (orderNumber / saleNumber), nombre o correo del cliente',
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por estado coherente de orden/venta',
    enum: ADMIN_ORDER_QUERY_STATUSES,
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsIn(ADMIN_ORDER_QUERY_STATUSES)
  status?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 10;
}
