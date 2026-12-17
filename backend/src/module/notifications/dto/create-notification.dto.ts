import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';
import { IsReferencePair } from './validators/is-reference-pair.validator';

export class CreateNotificationDto {
  @ApiProperty({ description: 'UUID del usuario destinatario' })
  @IsUUID('4', { message: 'userId debe ser un UUID v4 válido' })
  @IsNotEmpty({ message: 'userId es requerido' })
  userId!: string;

  @ApiProperty({ description: 'Módulo de origen de la notificación' })
  @IsString({ message: 'module debe ser una cadena de texto' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Length(2, 50, { message: 'module debe tener entre 2 y 50 caracteres' })
  module!: string;

  @ApiProperty({
    description: 'Tipo de evento en UPPER_SNAKE_CASE',
    example: 'ORDER_STATUS_CHANGED',
  })
  @IsString({ message: 'type debe ser una cadena de texto' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Length(2, 80, { message: 'type debe tener entre 2 y 80 caracteres' })
  @Matches(/^[A-Z0-9]+(_[A-Z0-9]+)*$/, {
    message:
      'type debe estar en formato UPPER_SNAKE_CASE (ej. ORDER_STATUS_CHANGED)',
  })
  type!: string;

  @ApiProperty({ description: 'Título de la notificación' })
  @IsString({ message: 'title debe ser una cadena de texto' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Length(1, 160, { message: 'title debe tener entre 1 y 160 caracteres' })
  title!: string;

  @ApiProperty({ description: 'Mensaje de la notificación' })
  @IsString({ message: 'message debe ser una cadena de texto' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Length(1, 2000, { message: 'message debe tener entre 1 y 2000 caracteres' })
  message!: string;

  @ApiPropertyOptional({
    enum: NotificationPriority,
    default: NotificationPriority.MEDIUM,
  })
  @IsEnum(NotificationPriority, {
    message: 'priority debe ser un enum válido (HIGH, MEDIUM, LOW)',
  })
  @IsOptional()
  priority?: NotificationPriority = NotificationPriority.MEDIUM;

  @ApiPropertyOptional({
    enum: NotificationStatus,
    default: NotificationStatus.NEW,
  })
  @IsEnum(NotificationStatus, {
    message: 'status debe ser un enum válido (NEW, IN_REVIEW, RESOLVED)',
  })
  @IsOptional()
  status?: NotificationStatus = NotificationStatus.NEW;

  @ApiPropertyOptional({ description: 'UUID de entidad de referencia' })
  @IsOptional()
  @IsUUID('4', { message: 'referenceId debe ser un UUID v4 válido' })
  @IsReferencePair({
    message:
      'referenceId y referenceType deben estar ambos presentes o ambos ausentes',
  })
  referenceId?: string;

  @ApiPropertyOptional({
    description: 'Tipo de entidad de referencia (ej. Order, Product)',
  })
  @IsOptional()
  @IsString({ message: 'referenceType debe ser una cadena de texto' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Length(2, 80, {
    message: 'referenceType debe tener entre 2 y 80 caracteres',
  })
  @IsReferencePair({
    message:
      'referenceId y referenceType deben estar ambos presentes o ambos ausentes',
  })
  referenceType?: string;

  @ApiPropertyOptional({
    description:
      'Clave estable por evento y tipo para impedir duplicados por destinatario',
  })
  @IsOptional()
  @IsString()
  @Length(1, 140)
  idempotencyKey?: string;
}
