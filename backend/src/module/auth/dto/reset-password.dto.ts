import { IsNotEmpty, IsString, Matches, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { PASSWORD_COMPLEXITY_REGEX } from './change-password.dto';

export class ResetPasswordDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'El token debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El token es requerido' })
  @MinLength(32, {
    message: 'El token de recuperación debe tener un formato válido',
  })
  token!: string;

  @IsString({ message: 'La nueva contraseña debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'La nueva contraseña es requerida' })
  @MinLength(8, {
    message: 'La nueva contraseña debe tener al menos 8 caracteres',
  })
  @Matches(PASSWORD_COMPLEXITY_REGEX, {
    message:
      'La nueva contraseña debe incluir al menos una letra mayúscula, una letra minúscula, un número y un carácter especial',
  })
  newPassword!: string;
}
