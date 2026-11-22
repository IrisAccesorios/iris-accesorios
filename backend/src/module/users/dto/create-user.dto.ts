import {
  IsEmail,
  IsString,
  IsNotEmpty,
  IsArray,
  IsUUID,
  IsOptional,
  MaxLength,
  MinLength,
  Matches,
  IsIn,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { VALID_MODULE_CODES } from '../enums/module-code.enum';

export class CreateUserDto {
  @ApiProperty({ description: 'Nombre del usuario', example: 'Juan' })
  @IsString({ message: 'El nombre debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MaxLength(100, { message: 'El nombre no puede exceder 100 caracteres' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  firstName!: string;

  @ApiProperty({ description: 'Apellido del usuario', example: 'Pérez' })
  @IsString({ message: 'El apellido debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El apellido es obligatorio' })
  @MaxLength(100, { message: 'El apellido no puede exceder 100 caracteres' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  lastName!: string;

  @ApiProperty({
    description: 'Nombre de usuario único para inicio de sesión en ERP',
    example: 'juan.perez',
  })
  @IsString({ message: 'El nombre de usuario debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El nombre de usuario es obligatorio' })
  @MinLength(3, {
    message: 'El nombre de usuario debe tener al menos 3 caracteres',
  })
  @MaxLength(50, {
    message: 'El nombre de usuario no puede exceder 50 caracteres',
  })
  @Matches(/^[a-zA-Z0-9._-]+$/, {
    message:
      'El nombre de usuario solo puede contener letras, números, puntos, guiones y guiones bajos',
  })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  username!: string;

  @ApiProperty({
    description: 'Correo electrónico del usuario',
    example: 'juan.perez@ecommerce.local',
  })
  @IsEmail({}, { message: 'El formato del correo es inválido' })
  @IsNotEmpty({ message: 'El correo electrónico es obligatorio' })
  @MaxLength(150, {
    message: 'El correo electrónico no puede exceder 150 caracteres',
  })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.toLowerCase().trim() : value,
  )
  email!: string;

  @ApiPropertyOptional({
    description:
      'Teléfono de contacto del usuario en formato nacional o internacional E.164',
    example: '+503 7123-4567',
  })
  @IsOptional()
  @IsString({ message: 'El teléfono debe ser una cadena de texto' })
  @MaxLength(25, { message: 'El teléfono no puede exceder 25 caracteres' })
  @Matches(/^\+?[0-9\s\-()]{7,25}$/, {
    message: 'El teléfono contiene caracteres inválidos o longitud incorrecta',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  phone?: string | null;

  @ApiProperty({
    description: 'Lista de IDs de roles a asignar al usuario (UUIDs versión 4)',
    example: ['a2b16384-c113-49cd-b5d6-8c4d5865dec1'],
    type: [String],
  })
  @IsArray({ message: 'Los roles deben ser un arreglo' })
  @IsUUID('4', {
    each: true,
    message: 'Cada ID de rol debe ser un UUID versión 4 válido',
  })
  roleIds!: string[];

  @ApiPropertyOptional({
    description: 'Lista de códigos de módulos admitidos a asignar al usuario',
    example: ['dashboard', 'suppliers', 'orders'],
    type: [String],
    enum: VALID_MODULE_CODES,
  })
  @IsOptional()
  @IsArray({ message: 'Los permisos de módulo deben ser un arreglo' })
  @IsString({
    each: true,
    message: 'Cada permiso de módulo debe ser una cadena de texto',
  })
  @IsIn(VALID_MODULE_CODES, {
    each: true,
    message: 'Uno o más códigos de módulo son inválidos',
  })
  modulePermissions?: string[];
}
