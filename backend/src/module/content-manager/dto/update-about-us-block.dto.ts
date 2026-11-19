import { IsString, MaxLength, IsOptional, IsBoolean } from 'class-validator';
import { Transform } from 'class-transformer';
import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateAboutUsBlockDto {
  @ApiPropertyOptional({
    description: 'Texto descriptivo para el snapshot de borrador del bloque',
    maxLength: 10000,
    example:
      'Nuestra empresa nació en 2010 con el objetivo de transformar digitalmente las empresas.',
  })
  @IsOptional()
  @IsString({ message: 'El texto debe ser una cadena de caracteres.' })
  @MaxLength(10000, {
    message: 'El texto no puede exceder los 10000 caracteres.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  text?: string;

  @ApiPropertyOptional({
    description:
      'Indicador para eliminar la imagen actualmente asociada al borrador',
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
        'No se puede enviar un archivo de imagen y solicitar la eliminación de la imagen actual simultáneamente',
      );
    }
  }
}
