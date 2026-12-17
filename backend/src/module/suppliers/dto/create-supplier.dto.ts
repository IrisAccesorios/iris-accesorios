import {
  IsString,
  MinLength,
  MaxLength,
  IsEmail,
  IsIn,
  Matches,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const SUPPLIER_TAXPAYER_TYPES = [
  'NATURAL',
  'JURIDICA',
  'PERSONA_NATURAL',
  'PERSONA_JURIDICA',
  'PEQUENO_CONTRIBUYENTE',
  'MEDIANO_CONTRIBUYENTE',
  'GRAN_CONTRIBUYENTE',
  'PEQUENO',
  'MEDIANO',
  'GRANDE',
  'NO_CONTRIBUYENTE',
  'OTRO',
] as const;

export type SupplierTaxpayerType = (typeof SUPPLIER_TAXPAYER_TYPES)[number];

export const SV_PHONE_REGEX = /^(?:\+503[\s-]?)?[267]\d{3}[\s-]?\d{4}$/;
export const SV_NRC_REGEX = /^(?:\d{1,7}-\d|\d{2,8})$/;
export const SV_NIT_REGEX =
  /^(?:(?:\d{4}-\d{6}-\d{3}-\d|\d{14})|(?:\d{8}-\d|\d{9}))$/;
// eslint-disable-next-line no-control-regex
export const COMMERCIAL_NAME_REGEX = /^[^\u0000-\u001F\u007F]+$/;

export function normalizeSalvadoranPhoneValue(raw: string): string {
  const digitsAndPlus = raw.replace(/[^\d+]/g, '');
  if (/^[267]\d{7}$/.test(digitsAndPlus)) {
    return `+503${digitsAndPlus}`;
  }
  if (/^\+503[267]\d{7}$/.test(digitsAndPlus)) {
    return digitsAndPlus;
  }
  return raw;
}

export function transformOptionalSupplierString(
  value: unknown,
  mode: 'trim' | 'lower' | 'upper' | 'phone' = 'trim',
): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return value;

  const trimmed = value.trim();
  if (trimmed.length === 0) return null;

  if (mode === 'lower') return trimmed.toLowerCase();
  if (mode === 'upper') return trimmed.toUpperCase();
  if (mode === 'phone') {
    return SV_PHONE_REGEX.test(trimmed)
      ? normalizeSalvadoranPhoneValue(trimmed)
      : trimmed;
  }
  return trimmed;
}

export class CreateSupplierDto {
  @ApiProperty({
    description:
      'Nombre comercial o razón social del proveedor (2 a 150 caracteres)',
    example: 'Distribuidora San Salvador S.A. de C.V.',
    minLength: 2,
    maxLength: 150,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'El nombre comercial debe ser una cadena de texto' })
  @MinLength(2, {
    message: 'El nombre comercial debe tener al menos 2 caracteres',
  })
  @MaxLength(150, {
    message: 'El nombre comercial no puede exceder 150 caracteres',
  })
  @Matches(COMMERCIAL_NAME_REGEX, {
    message: 'El nombre comercial contiene caracteres de control no permitidos',
  })
  name!: string;

  @ApiPropertyOptional({
    description: 'Nombre de la persona de contacto',
    example: 'Juan Pérez',
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) =>
    transformOptionalSupplierString(value, 'trim'),
  )
  @ValidateIf((_obj, value) => value !== undefined && value !== null)
  @IsString({ message: 'El nombre de contacto debe ser una cadena de texto' })
  @MinLength(2, {
    message: 'El nombre de contacto debe tener al menos 2 caracteres',
  })
  @MaxLength(150, {
    message: 'El nombre de contacto no puede exceder 150 caracteres',
  })
  contactName?: string | null;

  @ApiPropertyOptional({
    description:
      'Teléfono de contacto de El Salvador (8 dígitos iniciando en 2, 6 o 7, con o sin +503)',
    example: '7594-3334',
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) =>
    transformOptionalSupplierString(value, 'phone'),
  )
  @ValidateIf((_obj, value) => value !== undefined && value !== null)
  @IsString({ message: 'El teléfono debe ser una cadena de texto' })
  @Matches(SV_PHONE_REGEX, {
    message:
      'El teléfono debe ser un número válido de El Salvador (ej. 7594-3334 o +50375943334)',
  })
  phone?: string | null;

  @ApiPropertyOptional({
    description: 'Correo electrónico de contacto',
    example: 'contacto@sansalvador.sv',
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) =>
    transformOptionalSupplierString(value, 'lower'),
  )
  @ValidateIf((_obj, value) => value !== undefined && value !== null)
  @IsString({ message: 'El correo electrónico debe ser una cadena de texto' })
  @IsEmail({}, { message: 'El correo electrónico no tiene un formato válido' })
  @MaxLength(150, {
    message: 'El correo electrónico no puede exceder 150 caracteres',
  })
  email?: string | null;

  @ApiPropertyOptional({
    description: 'Dirección física del proveedor',
    example: 'Calle Principal #123, San Salvador',
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) =>
    transformOptionalSupplierString(value, 'trim'),
  )
  @ValidateIf((_obj, value) => value !== undefined && value !== null)
  @IsString({ message: 'La dirección debe ser una cadena de texto' })
  @MaxLength(500, { message: 'La dirección no puede exceder 500 caracteres' })
  address?: string | null;

  @ApiPropertyOptional({
    description: 'Número de Registro de Contribuyente (NRC) de El Salvador',
    example: '123456-7',
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) =>
    transformOptionalSupplierString(value, 'trim'),
  )
  @ValidateIf((_obj, value) => value !== undefined && value !== null)
  @IsString({ message: 'El NRC debe ser una cadena de texto' })
  @MaxLength(20, { message: 'El NRC no puede exceder 20 caracteres' })
  @Matches(SV_NRC_REGEX, {
    message:
      'El NRC debe tener formato válido de El Salvador (ej. 123456-7 o 1234567)',
  })
  nrc?: string | null;

  @ApiPropertyOptional({
    description: 'Tipo de contribuyente',
    enum: SUPPLIER_TAXPAYER_TYPES,
    example: 'GRAN_CONTRIBUYENTE',
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) =>
    transformOptionalSupplierString(value, 'upper'),
  )
  @ValidateIf((_obj, value) => value !== undefined && value !== null)
  @IsString({
    message: 'El tipo de contribuyente debe ser una cadena de texto',
  })
  @IsIn(SUPPLIER_TAXPAYER_TYPES, {
    message: 'El tipo de contribuyente no es válido',
  })
  taxpayerType?: SupplierTaxpayerType | null;

  @ApiPropertyOptional({
    description:
      'NIT de El Salvador (14 dígitos tradicionales o 9 dígitos DUI homologado)',
    example: '0614-290290-101-2',
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) =>
    transformOptionalSupplierString(value, 'trim'),
  )
  @ValidateIf((_obj, value) => value !== undefined && value !== null)
  @IsString({ message: 'El NIT debe ser una cadena de texto' })
  @MaxLength(25, { message: 'El NIT no puede exceder 25 caracteres' })
  @Matches(SV_NIT_REGEX, {
    message:
      'El NIT debe tener formato válido de El Salvador (0614-290290-101-2 o DUI homologado 01234567-8)',
  })
  nit?: string | null;

  @ApiPropertyOptional({
    description: 'Giro o actividad económica del proveedor',
    example: 'Venta al por mayor de accesorios y bisutería',
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) =>
    transformOptionalSupplierString(value, 'trim'),
  )
  @ValidateIf((_obj, value) => value !== undefined && value !== null)
  @IsString({ message: 'La actividad económica debe ser una cadena de texto' })
  @MinLength(2, {
    message: 'La actividad económica debe tener al menos 2 caracteres',
  })
  @MaxLength(200, {
    message: 'La actividad económica no puede exceder 200 caracteres',
  })
  economicActivity?: string | null;
}
