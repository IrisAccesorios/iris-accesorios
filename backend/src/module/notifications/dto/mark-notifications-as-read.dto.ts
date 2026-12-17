import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsUUID,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class MarkNotificationsAsReadDto {
  @ApiProperty({
    description:
      'Array de IDs de notificaciones a marcar como leídas (1 a 100 UUIDs únicos)',
    example: ['123e4567-e89b-12d3-a456-426614174000'],
  })
  @IsArray({ message: 'notificationIds debe ser una lista de UUIDs' })
  @ArrayMinSize(1, { message: 'notificationIds debe contener al menos 1 ID' })
  @ArrayMaxSize(100, {
    message: 'notificationIds no puede contener más de 100 IDs',
  })
  @ArrayUnique({ message: 'notificationIds no debe contener IDs duplicados' })
  @IsUUID('all', {
    each: true,
    message: 'Cada elemento de notificationIds debe ser un UUID válido',
  })
  notificationIds!: string[];
}
