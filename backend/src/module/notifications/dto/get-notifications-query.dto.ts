import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';

export class GetNotificationsQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page debe ser un número entero' })
  @Min(1, { message: 'page debe ser mayor o igual a 1' })
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit debe ser un número entero' })
  @Min(1, { message: 'limit debe ser mayor o igual a 1' })
  @Max(100, { message: 'limit no puede ser mayor a 100' })
  limit: number = 20;

  @ApiPropertyOptional({
    description: 'Búsqueda por texto en título o mensaje',
    maxLength: 100,
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  })
  @IsString({ message: 'search debe ser una cadena de texto' })
  @MaxLength(100, { message: 'search no puede exceder 100 caracteres' })
  search?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por módulo de origen (ORDERS, INVENTORY, CUSTOMERS)',
    enum: ['ORDERS', 'INVENTORY', 'CUSTOMERS'],
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsIn(['ORDERS', 'INVENTORY', 'CUSTOMERS'], {
    message: 'module debe ser uno de: ORDERS, INVENTORY, CUSTOMERS',
  })
  module?: string;

  @ApiPropertyOptional({ enum: NotificationPriority })
  @IsOptional()
  @IsEnum(NotificationPriority, {
    message: 'priority debe ser un enum válido (HIGH, MEDIUM, LOW)',
  })
  priority?: NotificationPriority;

  @ApiPropertyOptional({ enum: NotificationStatus })
  @IsOptional()
  @IsEnum(NotificationStatus, {
    message: 'status debe ser un enum válido (NEW, IN_REVIEW, RESOLVED)',
  })
  status?: NotificationStatus;

  @ApiPropertyOptional({
    description: 'Filtrar por estado de lectura (true / false)',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean({ message: 'isRead debe ser un booleano (true o false)' })
  isRead?: boolean;

  @ApiPropertyOptional({
    enum: ['createdAt', 'priority', 'status', 'module'],
    default: 'createdAt',
  })
  @IsOptional()
  @IsIn(['createdAt', 'priority', 'status', 'module'], {
    message: 'sortBy debe ser uno de: createdAt, priority, status, module',
  })
  sortBy: 'createdAt' | 'priority' | 'status' | 'module' = 'createdAt';

  @ApiPropertyOptional({ enum: ['ASC', 'DESC'], default: 'DESC' })
  @IsOptional()
  @IsIn(['ASC', 'DESC'], { message: 'sortOrder debe ser ASC o DESC' })
  sortOrder: 'ASC' | 'DESC' = 'DESC';
}
