import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class BatchUpdateResultDto {
  @ApiProperty({
    description: 'Cantidad total de IDs solicitados en el lote',
    example: 5,
  })
  requestedCount!: number;

  @ApiProperty({
    description:
      'Cantidad de notificaciones efectivamente actualizadas a leídas',
    example: 3,
  })
  updatedCount!: number;

  @ApiProperty({
    description: 'Cantidad de notificaciones que ya estaban leídas previamente',
    example: 2,
  })
  alreadyReadCount!: number;

  @ApiPropertyOptional({
    description: 'Cantidad total de registros afectados (compatibilidad)',
    example: 5,
  })
  affectedCount?: number;
}
