import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsUUID,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  IsInt,
  Min,
  Max,
  IsBoolean,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { IsValidBannerLink } from '../validators/is-valid-banner-link.validator';

export class CreateHeroBannerDto {
  @ApiPropertyOptional({
    description:
      'UUID del asset multimedia previamente cargado en el CMS (opcional si se adjunta archivo)',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsOptional()
  @IsUUID('4', { message: 'imageAssetId debe ser un UUID v4 válido.' })
  imageAssetId?: string;

  @ApiPropertyOptional({
    description:
      'UUID de imagen móvil preexistente (si no se adjunta mobileFile)',
  })
  @IsOptional()
  @IsUUID('4')
  mobileImageAssetId?: string;

  @ApiPropertyOptional({
    description:
      'Enlace opcional de redirección: ruta relativa interna segura (/catalogo) o URL absoluta HTTPS (https://...)',
    example: '/catalogo/ofertas-verano',
    maxLength: 2048,
  })
  @IsOptional()
  @IsString({ message: 'link debe ser una cadena de texto.' })
  @MaxLength(2048, { message: 'link no puede exceder 2048 caracteres.' })
  @IsValidBannerLink()
  link?: string;

  @ApiPropertyOptional({
    description:
      'Posición ordinal en el carrusel (1 a 3). Si se omite, la lógica de negocio lo insertará al final de la secuencia vigente.',
    example: 1,
    minimum: 1,
    maximum: 3,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'position debe ser un número entero.' })
  @Min(1, { message: 'position mínima permitida es 1.' })
  @Max(3, { message: 'position máxima permitida es 3.' })
  position?: number;

  @ApiPropertyOptional({
    description: 'Estado de activación del banner para despliegue público',
    default: true,
    example: true,
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true' || value === true || value === 1 || value === '1') {
      return true;
    }
    if (value === 'false' || value === false || value === 0 || value === '0') {
      return false;
    }
    return value;
  })
  @IsBoolean({ message: 'isActive debe ser un valor booleano.' })
  isActive?: boolean = true;
}
