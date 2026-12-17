import {
  IsArray,
  ArrayNotEmpty,
  ArrayUnique,
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { VALID_MODULE_CODES } from '../enums/module-code.enum';
import { normalizeModulePermissionsArray } from './replace-user-module-permissions.dto';

export class UpdateUserDto {
  @ApiPropertyOptional({ description: 'Nombre del usuario', example: 'Juan' })
  @ValidateIf((_obj, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'El nombre debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MinLength(1, { message: 'El nombre debe tener al menos 1 carácter' })
  @MaxLength(100, { message: 'El nombre no puede exceder 100 caracteres' })
  firstName?: string;

  @ApiPropertyOptional({
    description: 'Apellido del usuario',
    example: 'Pérez',
  })
  @ValidateIf((_obj, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'El apellido debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El apellido es obligatorio' })
  @MinLength(1, { message: 'El apellido debe tener al menos 1 carácter' })
  @MaxLength(100, { message: 'El apellido no puede exceder 100 caracteres' })
  lastName?: string;

  @ApiPropertyOptional({
    description: 'Nombre de usuario único para inicio de sesión en ERP',
    example: 'juan.perez',
  })
  @ValidateIf((_obj, value) => value !== undefined)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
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
  username?: string;

  @ApiPropertyOptional({
    description: 'Correo electrónico del usuario',
    example: 'juan.perez@ecommerce.local',
  })
  @ValidateIf((_obj, value) => value !== undefined)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString({ message: 'El correo electrónico debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El correo electrónico es obligatorio' })
  @IsEmail({}, { message: 'El formato del correo es inválido' })
  @MaxLength(150, {
    message: 'El correo electrónico no puede exceder 150 caracteres',
  })
  email?: string;

  @ApiPropertyOptional({
    description:
      'Teléfono de contacto del usuario (enviar null o cadena vacía para limpiar)',
    example: '+503 7123-4567',
    nullable: true,
  })
  @Transform(({ value }) => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
    return value;
  })
  @IsOptional()
  @IsString({ message: 'El teléfono debe ser una cadena de texto' })
  @MaxLength(25, { message: 'El teléfono no puede exceder 25 caracteres' })
  @Matches(/^\+?[0-9\s\-()]{7,25}$/, {
    message: 'El teléfono contiene caracteres inválidos o longitud incorrecta',
  })
  phone?: string | null;

  @ApiPropertyOptional({
    description: 'Estado activo del usuario',
    example: true,
  })
  @ValidateIf((_obj, value) => value !== undefined)
  @IsBoolean({ message: 'El estado activo debe ser un valor booleano' })
  isActive?: boolean;

  @ApiPropertyOptional({
    description: 'Lista de IDs de roles a asignar al usuario (UUIDs versión 4)',
    example: ['a2b16384-c113-49cd-b5d6-8c4d5865dec1'],
    type: [String],
  })
  @ValidateIf((_obj, value) => value !== undefined)
  @IsArray({ message: 'Los roles deben ser un arreglo' })
  @ArrayNotEmpty({ message: 'El arreglo de roles no puede estar vacío' })
  @ArrayUnique({ message: 'Los IDs de roles no pueden estar duplicados' })
  @IsUUID('4', {
    each: true,
    message: 'Cada ID de rol debe ser un UUID versión 4 válido',
  })
  roleIds?: string[];

  @ApiPropertyOptional({
    description:
      'Lista de códigos de módulos asignados. Pasar [] revoca todos; omitir (undefined) conserva los actuales.',
    example: ['dashboard', 'inventory'],
    type: [String],
    enum: VALID_MODULE_CODES,
  })
  @ValidateIf((_obj, value) => value !== undefined)
  @Transform(({ value }) => normalizeModulePermissionsArray(value))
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
