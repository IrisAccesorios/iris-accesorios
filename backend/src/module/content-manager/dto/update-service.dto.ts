import {
  IsString,
  MaxLength,
  IsOptional,
  IsInt,
  Min,
  Max,
  IsEnum,
  IsBoolean,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ContentServiceStatus } from '../enums/content-service-status.enum';

export class UpdateServiceDto {
  @ApiPropertyOptional({
    description: 'Nuevo título descriptivo del servicio',
    maxLength: 120,
    example: 'Consultoría en Nube y DevOps',
  })
  @IsOptional()
  @IsString({ message: 'El título debe ser una cadena de texto.' })
  @MaxLength(120, { message: 'El título no puede exceder los 120 caracteres.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  title?: string;

  @ApiPropertyOptional({
    description: 'Nueva descripción detallada del servicio',
    maxLength: 1000,
    example:
      'Diseño e implementación de arquitecturas cloud nativas de alta resiliencia y pipelines CI/CD automatizados.',
  })
  @IsOptional()
  @IsString({ message: 'La descripción debe ser una cadena de texto.' })
  @MaxLength(1000, {
    message: 'La descripción no puede exceder los 1000 caracteres.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  description?: string;

  @ApiPropertyOptional({
    description: 'Nueva posición ordinal en el catálogo (1 a 6)',
    minimum: 1,
    maximum: 6,
    example: 2,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La posición debe ser un número entero.' })
  @Min(1, { message: 'La posición mínima permitida es 1.' })
  @Max(6, { message: 'La posición máxima permitida es 6.' })
  position?: number;

  @ApiPropertyOptional({
    description: 'Nuevo estado del servicio (DRAFT o PUBLISHED)',
    enum: ContentServiceStatus,
    example: ContentServiceStatus.PUBLISHED,
  })
  @IsOptional()
  @IsEnum(ContentServiceStatus, {
    message: 'El estado debe ser DRAFT o PUBLISHED.',
  })
  status?: ContentServiceStatus;

  @ApiPropertyOptional({
    description:
      'Indicador booleano para desvincular la imagen actual sin reemplazarla',
    example: false,
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'removeImage debe ser un valor booleano.' })
  @Transform(({ value }) => value === 'true' || value === true)
  removeImage?: boolean;

  validateMultipartConflict(file?: Express.Multer.File): void {
    if (
      this.removeImage === true &&
      file &&
      file.buffer &&
      file.buffer.length > 0
    ) {
      throw new BadRequestException(
        'No se puede enviar un archivo de imagen y solicitar su remoción al mismo tiempo',
      );
    }
  }

  validatePublicationTransition(
    currentEntity: {
      title?: string;
      description?: string;
      status?: ContentServiceStatus;
      imageAssetId?: string | null;
    },
    file?: Express.Multer.File,
  ): void {
    const finalStatus = this.status ?? currentEntity.status;
    if (finalStatus === ContentServiceStatus.PUBLISHED) {
      const finalTitle =
        this.title !== undefined
          ? this.title.trim()
          : currentEntity.title?.trim();
      const finalDescription =
        this.description !== undefined
          ? this.description.trim()
          : currentEntity.description?.trim();
      const hasImage =
        (file && file.buffer && file.buffer.length > 0) ||
        (Boolean(currentEntity.imageAssetId) && !this.removeImage);

      if (!finalTitle || !finalDescription || !hasImage) {
        throw new BadRequestException(
          'Un servicio solo puede publicarse si cuenta con título, descripción e imagen',
        );
      }
    }
  }
}
