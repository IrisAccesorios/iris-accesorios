import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength } from 'class-validator';
import {
  PASSWORD_POLICY_REGEX,
  PASSWORD_POLICY_MESSAGE,
} from '../../../common/constants/password.constant';
export class ResetEcommercePasswordDto {
  @ApiProperty({
    description: 'Autorización opaca temporal recibida al verificar OTP',
    writeOnly: true,
    example: 'TOKEN_FICTICIO_DE_43_CARACTERES',
    minLength: 43,
    maxLength: 43,
  })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  resetAuthorization!: string;
  @ApiProperty({
    description: 'Nueva contraseña (igual política que registro e-commerce)',
    writeOnly: true,
    example: 'EjemploSeguro123!',
    minLength: 8,
    maxLength: 100,
  })
  @IsString()
  @MaxLength(100)
  @Matches(PASSWORD_POLICY_REGEX, { message: PASSWORD_POLICY_MESSAGE })
  newPassword!: string;
  @ApiProperty({
    description: 'Repetir nueva contraseña',
    writeOnly: true,
    example: 'EjemploSeguro123!',
  })
  @IsString()
  @MaxLength(100)
  confirmPassword!: string;
}
