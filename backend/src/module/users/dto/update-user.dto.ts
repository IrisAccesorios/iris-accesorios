import { PartialType } from '@nestjs/swagger';
import { CreateUserDto } from './create-user.dto';
import { IsBoolean, IsOptional, IsArray, IsString, IsIn } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { VALID_MODULE_CODES } from '../enums/module-code.enum';

export class UpdateUserDto extends PartialType(CreateUserDto) {
  @ApiPropertyOptional({
    description: 'Estado activo del usuario',
    example: true,
  })
  @IsOptional()
  @IsBoolean({ message: 'El estado activo debe ser un valor booleano' })
  isActive?: boolean;

  @ApiPropertyOptional({
    description:
      'Lista de códigos de módulos asignados. Pasar [] revoca todos; omitir (undefined) conserva los actuales.',
    example: ['dashboard', 'inventory'],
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
  override modulePermissions?: string[];
}
