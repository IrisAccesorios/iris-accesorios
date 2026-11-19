import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsInt,
  IsUUID,
  Max,
  Min,
  ValidateNested,
  ArrayMinSize,
  ArrayMaxSize,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsValidServiceReorderSequence } from '../validators/is-valid-service-reorder-sequence.validator';

export class ReorderServiceItemDto {
  @ApiProperty({
    description: 'UUID del servicio a reordenar',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  @IsUUID('4', { message: 'id debe ser un UUID v4 válido.' })
  id!: string;

  @ApiProperty({
    description: 'Nueva posición ordinal asignada en la secuencia (1 a 6)',
    example: 1,
    minimum: 1,
    maximum: 6,
  })
  @Type(() => Number)
  @IsInt({ message: 'position debe ser un número entero.' })
  @Min(1, { message: 'position mínima permitida es 1.' })
  @Max(6, { message: 'position máxima permitida es 6.' })
  position!: number;
}

export class ReorderServicesDto {
  @ApiProperty({
    description:
      'Arreglo de elementos a reordenar. Debe contener entre 1 y 6 elementos, con IDs únicos y formando una secuencia continua 1..N sin saltos.',
    type: [ReorderServiceItemDto],
    example: [
      { id: '550e8400-e29b-41d4-a716-446655440001', position: 1 },
      { id: '550e8400-e29b-41d4-a716-446655440002', position: 2 },
    ],
  })
  @IsArray({
    message: 'items debe ser un arreglo de elementos de reordenamiento.',
  })
  @ArrayMinSize(1, {
    message: 'Debe enviar al menos 1 servicio para reordenar.',
  })
  @ArrayMaxSize(6, {
    message: 'No se pueden enviar más de 6 servicios para reordenar.',
  })
  @ValidateNested({ each: true })
  @Type(() => ReorderServiceItemDto)
  @IsValidServiceReorderSequence()
  items!: ReorderServiceItemDto[];
}
