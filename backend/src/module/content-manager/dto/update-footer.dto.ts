import {
  IsString,
  MaxLength,
  IsOptional,
  IsEmail,
  IsUrl,
  Matches,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

const trimAndEmptyToNull = ({ value }: { value: any }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

export class UpdateFooterDto {
  @ApiPropertyOptional({
    description: 'Dirección física de la empresa',
    maxLength: 500,
    example: 'Av. Reforma 222, Piso 10, Cuauhtémoc, CDMX',
    nullable: true,
  })
  @IsOptional()
  @Transform(trimAndEmptyToNull)
  @IsString({ message: 'La dirección debe ser una cadena de texto' })
  @MaxLength(500, {
    message: 'La dirección no puede exceder los 500 caracteres',
  })
  address?: string | null;

  @ApiPropertyOptional({
    description: 'Correo electrónico de contacto global',
    maxLength: 254,
    example: 'contacto@enterprise.com',
    nullable: true,
  })
  @IsOptional()
  @Transform(trimAndEmptyToNull)
  @IsEmail(
    {},
    { message: 'El correo electrónico debe tener un formato válido' },
  )
  @MaxLength(254, {
    message: 'El correo electrónico no puede exceder los 254 caracteres',
  })
  email?: string | null;

  @ApiPropertyOptional({
    description: 'Teléfono de contacto con prefijo internacional opcional',
    maxLength: 40,
    example: '+52 55 1234 5678',
    nullable: true,
  })
  @IsOptional()
  @Transform(trimAndEmptyToNull)
  @IsString({ message: 'El teléfono debe ser una cadena de texto' })
  @MaxLength(40, { message: 'El teléfono no puede exceder los 40 caracteres' })
  @Matches(/^[+]?[\d\s\-().]+$/, {
    message:
      'El teléfono solo puede contener números, espacios, guiones, puntos y el símbolo + al inicio',
  })
  phone?: string | null;

  @ApiPropertyOptional({
    description: 'Enlace al perfil de Facebook (debe usar HTTPS)',
    maxLength: 2048,
    example: 'https://facebook.com/enterprise',
    nullable: true,
  })
  @IsOptional()
  @Transform(trimAndEmptyToNull)
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    {
      message:
        'La URL de Facebook debe utilizar estrictamente el protocolo https://',
    },
  )
  @MaxLength(2048, {
    message: 'La URL de Facebook no puede exceder los 2048 caracteres',
  })
  facebookUrl?: string | null;

  @ApiPropertyOptional({
    description: 'Enlace al perfil de Instagram (debe usar HTTPS)',
    maxLength: 2048,
    example: 'https://instagram.com/enterprise',
    nullable: true,
  })
  @IsOptional()
  @Transform(trimAndEmptyToNull)
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    {
      message:
        'La URL de Instagram debe utilizar estrictamente el protocolo https://',
    },
  )
  @MaxLength(2048, {
    message: 'La URL de Instagram no puede exceder los 2048 caracteres',
  })
  instagramUrl?: string | null;

  @ApiPropertyOptional({
    description: 'Enlace al perfil de TikTok (debe usar HTTPS)',
    maxLength: 2048,
    example: 'https://tiktok.com/@enterprise',
    nullable: true,
  })
  @IsOptional()
  @Transform(trimAndEmptyToNull)
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    {
      message:
        'La URL de TikTok debe utilizar estrictamente el protocolo https://',
    },
  )
  @MaxLength(2048, {
    message: 'La URL de TikTok no puede exceder los 2048 caracteres',
  })
  tiktokUrl?: string | null;

  @ApiPropertyOptional({
    description: 'Enlace al perfil de X / Twitter (debe usar HTTPS)',
    maxLength: 2048,
    example: 'https://x.com/enterprise',
    nullable: true,
  })
  @IsOptional()
  @Transform(trimAndEmptyToNull)
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    {
      message: 'La URL de X debe utilizar estrictamente el protocolo https://',
    },
  )
  @MaxLength(2048, {
    message: 'La URL de X no puede exceder los 2048 caracteres',
  })
  xUrl?: string | null;

  @ApiPropertyOptional({
    description: 'Descripción o texto institucional en el pie de página',
    maxLength: 1000,
    example:
      'Empresa líder en soluciones digitales para el sector corporativo.',
    nullable: true,
  })
  @IsOptional()
  @Transform(trimAndEmptyToNull)
  @IsString({ message: 'La descripción debe ser una cadena de texto' })
  @MaxLength(1000, {
    message: 'La descripción no puede exceder los 1000 caracteres',
  })
  description?: string | null;
}
