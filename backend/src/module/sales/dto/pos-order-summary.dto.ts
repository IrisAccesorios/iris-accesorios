import { ApiProperty } from '@nestjs/swagger';

export class PosOrderSummaryDto {
  @ApiProperty({
    example: 46.0,
    description: 'Subtotal acumulado bruto antes de descuentos',
  })
  subtotal!: number;

  @ApiProperty({
    example: 6.9,
    description: 'Monto total del descuento aplicado',
  })
  discount!: number;

  @ApiProperty({
    example: 34.6,
    description: 'Base imponible (neto gravado sin IVA)',
  })
  taxableBase!: number;

  @ApiProperty({
    example: 4.5,
    description: 'IVA 13% incluido en el total gravado (fórmula 13/113)',
  })
  taxIncluded!: number;

  @ApiProperty({
    example: 0.0,
    description: 'Monto total de ítems exentos de IVA',
  })
  exemptAmount!: number;

  @ApiProperty({
    example: 0.0,
    description: 'Monto total de ítems no sujetos a IVA',
  })
  nonSubjectAmount!: number;

  @ApiProperty({
    example: 39.1,
    description: 'Monto total final a cobrar (IVA incluido)',
  })
  total!: number;
}
