import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { OrderStatus } from '../enums/order-status.enum';

export class DeliveredItemDto {
  @ApiProperty({ description: 'ID de la línea del pedido' })
  @IsString()
  orderItemId!: string;

  @ApiProperty({ description: 'Cantidad entregada' })
  quantity!: number;
}

export class UpdateOrderStatusDto {
  @ApiProperty({
    enum: OrderStatus,
    description: 'Nuevo estado solicitado para la orden',
    example: OrderStatus.PENDING,
  })
  @IsEnum(OrderStatus, {
    message: 'El estado proporcionado no es un valor válido de OrderStatus',
  })
  status!: OrderStatus;

  @ApiPropertyOptional({
    description: 'Motivo o justificación de la actualización de estado',
    example: 'Entrega completada en sucursal',
  })
  @IsOptional()
  @IsString({
    message: 'Las notas o motivo deben ser una cadena de texto',
  })
  notes?: string;

  @ApiPropertyOptional({
    description:
      'Confirmar recepción del pago en mostrador para órdenes PAY_AT_STORE',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  confirmPayment?: boolean;

  @ApiPropertyOptional({
    description: 'Referencia o comprobante del pago registrado en mostrador',
    example: 'REC-12345',
  })
  @IsOptional()
  @IsString()
  paymentReference?: string;

  @ApiPropertyOptional({
    description:
      'Código de verificación de retiro presentado por el cliente en sucursal',
    example: 'RET-8921',
  })
  @IsOptional()
  @IsString()
  pickupVerificationCode?: string;

  @ApiPropertyOptional({
    description:
      'Tipo de documento presentado para cotejo operativo (ej. DUI, PASAPORTE)',
    example: 'DUI',
  })
  @IsOptional()
  @IsString()
  documentTypePresented?: string;

  @ApiPropertyOptional({
    description:
      'Bandera para permitir entrega parcial si existe política configurada',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  allowPartialDelivery?: boolean;

  @ApiPropertyOptional({
    description: 'Líneas a entregar en caso de entrega parcial permitida',
    type: [DeliveredItemDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DeliveredItemDto)
  deliveredItems?: DeliveredItemDto[];
}
