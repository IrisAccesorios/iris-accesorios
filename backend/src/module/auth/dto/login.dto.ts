import { IsNotEmpty, IsOptional, IsString, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class LoginDto {
  @IsOptional()
  _username?: string;

  @ApiProperty({
    description:
      'Nombre de usuario único para inicio de sesión en ERP (o correo electrónico para compatibilidad)',
    example: 'juan.perez',
  })
  @IsString({ message: 'El nombre de usuario debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El nombre de usuario es obligatorio' })
  get username(): string {
    return (
      this._username ||
      (typeof this.email === 'string' ? this.email.trim() : '')
    );
  }

  set username(val: string) { 
    this._username = typeof val === 'string' ? val.trim() : val;
  }

  @ApiPropertyOptional({
    description:
      'Identificador transicional por correo electrónico (compatibilidad heredada)',
    example: 'juan@example.com',
  })
  @IsOptional()
  @IsString({ message: 'El correo electrónico debe ser una cadena de texto' })
  email?: string;

  @ApiProperty({
    description: 'Contraseña del usuario',
    example: 'Password123!',
  })
  @IsString({ message: 'La contraseña debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'La contraseña es obligatoria' })
  @MinLength(6, { message: 'La contraseña debe tener al menos 6 caracteres' })
  password!: string;
}
