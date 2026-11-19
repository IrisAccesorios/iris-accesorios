import { IsNotEmpty, IsOptional, IsUUID } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AddFavoriteDto {
  @ApiProperty({
    example: 'a1b2c3d4-e5f6-4000-a000-ef1234567890',
    description: 'UUID del producto a agregar a favoritos',
  })
  @IsNotEmpty({ message: 'El productId es obligatorio' })
  @IsUUID('4', { message: 'El productId debe ser un UUID v4 válido' })
  productId!: string;

  @ApiPropertyOptional({
    example: 'b2c3d4e5-f6a7-4000-b000-ef1234567890',
    description:
      'ID de cliente (ignorado en rutas privadas sin permiso administrativo para evitar IDOR)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El customerId debe ser un UUID v4 válido' })
  customerId?: string;
}
