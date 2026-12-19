import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class RequestRefundDto {
  @ApiPropertyOptional({
    description: 'Motivo de la solicitud de reembolso',
    example: 'Cancelación de pedido solicitada antes del despacho',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({
    description: 'Clave de idempotencia para la transacción en pasarela',
    example: 'idemp-refund-9a8b7c6d',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  idempotencyKey?: string;

  @ApiPropertyOptional({
    description:
      'Bandera para forzar simulación de respuesta de pasarela en pruebas/sandbox',
    enum: ['SUCCESS', 'FAIL', 'PENDING'],
  })
  @IsOptional()
  @IsString()
  simulateGateway?: 'SUCCESS' | 'FAIL' | 'PENDING';
}
