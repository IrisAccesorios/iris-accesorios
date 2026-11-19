// src/modules/inventory/dto/query-inventory.dto.ts
import {
  IsOptional,
  IsUUID,
  IsEnum,
  IsString,
  IsDateString,
  IsIn,
  IsInt,
  Min,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { MovementType } from '../enums/movement-type.enum';

export interface QueryInventoryMovementsDto {
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  startDate?: string;
  endDate?: string;
  channel?: 'TIENDA_FISICA' | 'ECOMMERCE';
  responsibleUserId?: string;
  productId?: string;
  inventoryDetailId?: string;
  productVariantId?: string;
  branchId?: string;
  referenceType?: string;
  referenceId?: string;
  type?: MovementType;
  movementType?: MovementType;
  page?: number;
  limit?: number;
}

export class QueryMovementsDto implements QueryInventoryMovementsDto {
  @ApiPropertyOptional({
    description: 'Búsqueda por nombre del producto',
    example: 'Laptop',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    description: 'Fecha inicial del movimiento (ISO 8601 o YYYY-MM-DD)',
    example: '2026-01-01',
  })
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @ApiPropertyOptional({
    description: 'Fecha final del movimiento (ISO 8601 o YYYY-MM-DD)',
    example: '2026-12-31',
  })
  @IsOptional()
  @IsDateString()
  dateTo?: string;

  @ApiPropertyOptional({
    description: 'Canal de origen del movimiento',
    enum: ['TIENDA_FISICA', 'ECOMMERCE'],
    example: 'TIENDA_FISICA',
  })
  @IsOptional()
  @IsIn(['TIENDA_FISICA', 'ECOMMERCE'])
  channel?: 'TIENDA_FISICA' | 'ECOMMERCE';

  @ApiPropertyOptional({
    description: 'ID del usuario responsable del movimiento',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4')
  responsibleUserId?: string;

  @ApiPropertyOptional({
    description: 'ID del producto',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4')
  productId?: string;

  @ApiPropertyOptional({
    description: 'ID de la variante (inventory_details.id)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4')
  inventoryDetailId?: string;

  @ApiPropertyOptional({
    enum: MovementType,
    description: 'Tipo de movimiento de inventario',
  })
  @IsOptional()
  @IsEnum(MovementType)
  type?: MovementType;

  @ApiPropertyOptional({
    description: 'Tipo de referencia (ej. ORDER, PURCHASE, MANUAL_ADJUST)',
    example: 'ORDER',
  })
  @IsOptional()
  @IsString()
  referenceType?: string;

  @ApiPropertyOptional({
    description: 'ID del documento o entidad de referencia',
    example: 'ord-uuid-1',
  })
  @IsOptional()
  @IsString()
  referenceId?: string;

  @ApiPropertyOptional({
    description: 'ID de la variante de producto',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4')
  productVariantId?: string;

  @ApiPropertyOptional({
    description: 'ID de la sucursal',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiPropertyOptional({
    description: 'Fecha inicial (ISO 8601 o YYYY-MM-DD)',
    example: '2026-01-01',
  })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({
    description: 'Fecha final (ISO 8601 o YYYY-MM-DD)',
    example: '2026-12-31',
  })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({
    enum: MovementType,
    description: 'Tipo de movimiento de inventario (alias de type)',
  })
  @IsOptional()
  @IsEnum(MovementType)
  movementType?: MovementType;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => parseInt(String(value), 10))
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => parseInt(String(value), 10))
  @IsInt()
  @Min(1)
  limit?: number = 20;
}
