// src/purchases/dto/restock-existing-variant.dto.ts
import { IsUUID, IsInt, IsNumber, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class RestockExistingVariantDto {
  /** Referencia al inventory_detail existente */
  @ApiProperty({
    format: 'uuid',
    description: 'ID del detalle de inventario existente',
  })
  @IsUUID('4')
  inventoryDetailId!: string;

  /** RN-008: Entero positivo */
  @ApiProperty({
    example: 10,
    description: 'Cantidad a reabastecer (entero positivo mayor a 0)',
  })
  @IsInt()
  @Min(1)
  quantity!: number;

  /** RN-003: Costo unitario decimal no negativo */
  @ApiProperty({
    example: 9.0,
    description: 'Costo unitario de reabastecimiento (>= 0)',
  })
  @IsNumber()
  @Min(0)
  unitCost!: number;
}
