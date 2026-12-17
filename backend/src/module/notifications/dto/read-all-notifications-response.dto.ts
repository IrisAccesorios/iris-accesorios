import { ApiProperty } from '@nestjs/swagger';

export class ReadAllNotificationsResponseDto {
  @ApiProperty({
    description:
      'Cantidad de notificaciones pendientes que fueron marcadas como leídas',
    example: 15,
  })
  updatedCount!: number;

  @ApiProperty({
    description:
      'Cantidad restante de notificaciones no leídas después de la operación (generalmente 0)',
    example: 0,
  })
  unreadCount!: number;
}
