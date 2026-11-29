import { IsArray, IsString, IsIn } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { VALID_MODULE_CODES } from '../enums/module-code.enum';

export function normalizeModulePermissionsArray(value: unknown): unknown {
  if (!Array.isArray(value)) {
    return value;
  }
  const normalized = value.map((item) =>
    typeof item === 'string' ? item.trim() : item,
  );
  return normalized.every((item) => typeof item === 'string')
    ? Array.from(new Set(normalized))
    : normalized;
}

export class ReplaceUserModulePermissionsDto {
  @ApiProperty({
    description:
      'Arreglo de códigos canónicos de módulo a asignar al integrante. Enviar [] revoca todos los permisos.',
    example: ['dashboard', 'suppliers', 'orders'],
    type: [String],
    enum: VALID_MODULE_CODES,
  })
  @Transform(({ value }) => normalizeModulePermissionsArray(value))
  @IsArray({ message: 'modulePermissions debe ser un arreglo' })
  @IsString({
    each: true,
    message: 'Cada código de módulo debe ser una cadena de texto',
  })
  @IsIn(VALID_MODULE_CODES, {
    each: true,
    message:
      'Uno o más códigos de módulo no pertenecen al catálogo canónico admitido',
  })
  modulePermissions!: string[];
}
