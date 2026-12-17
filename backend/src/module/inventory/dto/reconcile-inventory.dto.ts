import {
  IsUUID,
  IsBoolean,
  IsOptional,
  IsString,
  IsArray,
  ValidateNested,
  IsInt,
  IsDateString,
  IsIn,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';

export class ReconcileInventoryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Filtrar reconciliación por sucursal específica',
  })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Filtrar reconciliación por variante de producto',
  })
  @IsOptional()
  @IsUUID('4')
  productVariantId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Filtrar reconciliación por detalle de inventario',
  })
  @IsOptional()
  @IsUUID('4')
  inventoryDetailId?: string;

  @ApiPropertyOptional({
    description:
      'Modo de ejecución diagnóstica sin mutación (por defecto true)',
    default: true,
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null) return true;
    return value === 'true' || value === true || value === 1 || value === '1';
  })
  @IsBoolean()
  dryRun?: boolean = true;

  @ApiPropertyOptional({
    description:
      'Fecha de corte de migración del ledger (ISO string) para clasificar pre/post baseline',
    example: '2026-01-01T00:00:00.000Z',
  })
  @IsOptional()
  @IsDateString()
  cutoffDate?: string;

  @ApiPropertyOptional({
    description: 'Formato de salida del diagnóstico',
    enum: ['json', 'csv'],
    default: 'json',
  })
  @IsOptional()
  @IsIn(['json', 'csv'])
  format?: 'json' | 'csv' = 'json';

  @ApiPropertyOptional({
    description: 'Si es true, sólo retorna registros con discrepancia != 0',
    default: true,
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null) return true;
    return value === 'true' || value === true || value === 1 || value === '1';
  })
  @IsBoolean()
  discrepanciesOnly?: boolean = true;
}

export class RepairDetailItemDto {
  @ApiProperty({
    format: 'uuid',
    description: 'ID del detalle de inventario a reparar',
  })
  @IsUUID('4')
  inventoryDetailId!: string;

  @ApiPropertyOptional({
    description:
      'Stock objetivo explícito. Si se omite, se alinea con el calculado por el ledger',
  })
  @IsOptional()
  @IsInt()
  targetStock?: number;

  @ApiPropertyOptional({
    description: 'Nota explicativa específica para este ítem',
  })
  @IsOptional()
  @IsString()
  notes?: string;
}

export class RepairReconciliationDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'ID de la sucursal de los ítems a reparar',
  })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiPropertyOptional({
    description:
      'Modo simulación (por defecto true). Para aplicar cambios debe pasarse false',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean = true;

  @ApiProperty({
    description:
      'Bandera obligatoria de aprobación para ejecutar reparaciones reales',
  })
  @IsBoolean()
  approved!: boolean;

  @ApiPropertyOptional({
    type: () => [RepairDetailItemDto],
    description:
      'Lista selectiva de ítems a reparar. Si se omite, repara todas las discrepancias de la sucursal',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RepairDetailItemDto)
  details?: RepairDetailItemDto[];

  @ApiPropertyOptional({
    description: 'Nota descriptiva general de la reparación',
  })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({
    description: 'Clave de idempotencia única para la operación de reparación',
  })
  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}
