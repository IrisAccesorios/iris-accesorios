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
import { IsValidReorderSequence } from '../validators/is-valid-reorder-sequence.validator';

export class ReorderItemDto {
  @ApiProperty({
    description: 'UUID del hero banner a reordenar',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  @IsUUID('4', { message: 'id debe ser un UUID v4 válido.' })
  id!: string;

  @ApiProperty({
    description: 'Nueva posición ordinal asignada en la secuencia (1 a 3)',
    example: 1,
    minimum: 1,
    maximum: 3,
  })
  @Type(() => Number)
  @IsInt({ message: 'position debe ser un número entero.' })
  @Min(1, { message: 'position mínima permitida es 1.' })
  @Max(3, { message: 'position máxima permitida es 3.' })
  position!: number;
}

export class ReorderHeroBannersDto {
  @ApiProperty({
    description:
      'Arreglo de elementos a reordenar. Debe contener entre 1 y 3 elementos, con IDs únicos y formando una secuencia continua 1..N sin saltos.',
    type: [ReorderItemDto],
    example: [
      { id: '550e8400-e29b-41d4-a716-446655440001', position: 1 },
      { id: '550e8400-e29b-41d4-a716-446655440002', position: 2 },
    ],
  })
  @IsArray({
    message: 'items debe ser un arreglo de elementos de reordenamiento.',
  })
  @ArrayMinSize(1, { message: 'Debe enviar al menos 1 banner para reordenar.' })
  @ArrayMaxSize(3, {
    message: 'No se pueden enviar más de 3 banners para reordenar.',
  })
  @ValidateNested({ each: true })
  @Type(() => ReorderItemDto)
  @IsValidReorderSequence()
  items!: ReorderItemDto[];
}
