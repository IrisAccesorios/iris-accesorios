import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsOptional,
  IsInt,
  Min,
  Max,
  IsEnum,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { BadRequestException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ContentServiceStatus } from '../enums/content-service-status.enum';

export class CreateServiceDto {
  @ApiProperty({
    description: 'Título descriptivo del servicio',
    maxLength: 120,
    example: 'Consultoría en Transformación Digital',
  })
  @IsString({ message: 'El título debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'El título es obligatorio.' })
  @MaxLength(120, { message: 'El título no puede exceder los 120 caracteres.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  title!: string;

  @ApiProperty({
    description: 'Descripción detallada del servicio ofrecido',
    maxLength: 1000,
    example:
      'Acompañamos a tu empresa en la modernización de procesos clave mediante tecnologías de nube y automatización avanzada.',
  })
  @IsString({ message: 'La descripción debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'La descripción es obligatoria.' })
  @MaxLength(1000, {
    message: 'La descripción no puede exceder los 1000 caracteres.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  description!: string;

  @ApiPropertyOptional({
    description:
      'Posición ordinal en el catálogo de servicios (1 a 6). Si no se envía, se calculará al final de la secuencia.',
    minimum: 1,
    maximum: 6,
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La posición debe ser un número entero.' })
  @Min(1, { message: 'La posición mínima permitida es 1.' })
  @Max(6, { message: 'La posición máxima permitida es 6.' })
  position?: number;

  @ApiPropertyOptional({
    description: 'Estado inicial del servicio (DRAFT o PUBLISHED)',
    enum: ContentServiceStatus,
    default: ContentServiceStatus.DRAFT,
    example: ContentServiceStatus.DRAFT,
  })
  @IsOptional()
  @IsEnum(ContentServiceStatus, {
    message: 'El estado debe ser DRAFT o PUBLISHED.',
  })
  status?: ContentServiceStatus = ContentServiceStatus.DRAFT;

  validatePublication(file?: Express.Multer.File): void {
    if (this.status === ContentServiceStatus.PUBLISHED) {
      const hasTitle = Boolean(this.title && this.title.trim());
      const hasDescription = Boolean(
        this.description && this.description.trim(),
      );
      const hasImage = Boolean(file && file.buffer && file.buffer.length > 0);

      if (!hasTitle || !hasDescription || !hasImage) {
        throw new BadRequestException(
          'Un servicio solo puede publicarse si cuenta con título, descripción e imagen',
        );
      }
    }
  }
}
