import { ApiProperty } from '@nestjs/swagger';

export class KpiCountResponseDto {
  @ApiProperty({
    description: 'Conteo escalar numérico total para la tarjeta de KPI',
    example: 12,
  })
  count!: number;
}
