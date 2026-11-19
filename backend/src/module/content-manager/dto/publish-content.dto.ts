import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export class PublishContentDto {
  @ApiProperty({
    description: 'Identificador del asset o sección a publicar',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsUUID('4')
  @IsNotEmpty()
  targetId!: string;

  @ApiPropertyOptional({
    description: 'Canal o ambiente destino de publicación',
    example: 'storefront_production',
    default: 'storefront_production',
  })
  @IsOptional()
  @IsString()
  channel?: string;

  @ApiPropertyOptional({
    description: 'Notas o comentario de auditoría sobre la publicación',
    example: 'Aprobado para campaña de temporada',
  })
  @IsOptional()
  @IsString()
  notes?: string;
}
