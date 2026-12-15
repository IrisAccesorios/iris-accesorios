import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class DeleteCustomerAccountDto {
  @ApiProperty({
    description:
      'Contraseña actual del comprador autenticado para confirmar la baja de su cuenta',
    example: 'MiClaveSegura2026!',
  })
  @IsString({ message: 'La contraseña actual debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'La contraseña actual es obligatoria' })
  @MaxLength(128, {
    message: 'La contraseña actual no puede exceder 128 caracteres',
  })
  currentPassword!: string;
}
