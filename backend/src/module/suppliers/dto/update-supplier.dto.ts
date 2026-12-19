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
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  COMMERCIAL_NAME_REGEX,
  SUPPLIER_TAXPAYER_TYPES,
  SupplierTaxpayerType,
  SV_NIT_REGEX,
  SV_NRC_REGEX,
  SV_PHONE_REGEX,
  transformOptionalSupplierString,
} from './create-supplier.dto';

export class UpdateSupplierDto {
  @ApiPropertyOptional({
    description:
      'Nombre comercial del proveedor (obligatorio si se envía; null o vacío produce 400)',
    example: 'Distribuidora San Salvador S.A. de C.V.',
    minLength: 2,
    maxLength: 150,
  })
  @ValidateIf((_obj, value) => value !== undefined)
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
  name?: string;

  @ApiPropertyOptional({
    description: 'Nombre de la persona de contacto (null o "" limpia el campo)',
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
    description: 'Teléfono de contacto El Salvador (null o "" limpia el campo)',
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
    description: 'Correo electrónico de contacto (null o "" limpia el campo)',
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
    description: 'Dirección física del proveedor (null o "" limpia el campo)',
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
    description: 'NRC de El Salvador (null o "" limpia el campo)',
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
    description: 'Tipo de contribuyente (null o "" limpia el campo)',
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
    description: 'NIT de El Salvador (null o "" limpia el campo)',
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
    description: 'Giro o actividad económica (null o "" limpia el campo)',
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
