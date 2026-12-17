import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';

export class NotificationDetailResponseDto {
  @ApiProperty({
    description: 'Identificador único de la notificación (UUID)',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    description: 'Identificador del usuario destinatario (UUID)',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  userId!: string;

  @ApiProperty({
    description:
      'Módulo de origen del catálogo del ERP (ej. ORDERS, INVENTORY, CUSTOMERS)',
    example: 'ORDERS',
  })
  module!: string;

  @ApiProperty({
    description: 'Evento técnico de notificación en formato UPPER_SNAKE_CASE',
    example: 'ORDER_STATUS_CHANGED',
  })
  type!: string;

  @ApiProperty({
    description: 'Título conciso de la notificación',
    example: 'Pedido #12345 actualizado',
  })
  title!: string;

  @ApiProperty({
    description: 'Cuerpo o mensaje descriptivo de la notificación',
    example: 'El pedido ha cambiado a estado EN RUTA.',
  })
  message!: string;

  @ApiProperty({
    description: 'Prioridad asignada a la notificación (HIGH, MEDIUM, LOW)',
    enum: NotificationPriority,
    example: NotificationPriority.MEDIUM,
  })
  priority!: NotificationPriority;

  @ApiProperty({
    description:
      'Estado funcional de la notificación (NEW, IN_REVIEW, RESOLVED)',
    enum: NotificationStatus,
    example: NotificationStatus.NEW,
  })
  status!: NotificationStatus;

  @ApiProperty({
    description: 'Indica si la notificación ya fue leída',
    example: false,
  })
  isRead!: boolean;

  @ApiPropertyOptional({
    description: 'Fecha y hora en que fue marcada como leída',
    example: '2026-09-26T14:00:00.000Z',
    nullable: true,
  })
  readAt?: Date | null;

  @ApiPropertyOptional({
    description:
      'Identificador de la entidad de referencia asociada (UUID u otro string)',
    example: 'd8c23d4e-b5f7-4c07-96a8-a28efbc2e541',
    nullable: true,
  })
  referenceId?: string | null;

  @ApiPropertyOptional({
    description:
      'Tipo o nombre del modelo de la entidad de referencia (ej. Order, Product)',
    example: 'Order',
    nullable: true,
  })
  referenceType?: string | null;

  @ApiProperty({
    description:
      'Fecha y hora de creación de la notificación en formato ISO 8601',
    example: '2026-09-26T12:00:00.000Z',
  })
  createdAt!: Date;

  @ApiProperty({
    description:
      'Fecha y hora de última actualización de la notificación en formato ISO 8601',
    example: '2026-09-26T12:00:00.000Z',
  })
  updatedAt!: Date;
}
