import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsInt,
  Min,
  IsArray,
  ArrayMinSize,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { MAX_SECTION_HEADING_LENGTH } from '../constants/legal-document.constants';
import { IsNotHtml } from '../validators/is-not-html.validator';
import { LegalBlockDto } from './legal-block.dto';

export class LegalSectionDto {
  @ApiProperty({
    description: 'Encabezado o título descriptivo de la sección legal',
    maxLength: MAX_SECTION_HEADING_LENGTH,
    example: '1. Aceptación de los Términos',
  })
  @IsString({ message: 'El encabezado debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El encabezado no puede estar vacío' })
  @MaxLength(MAX_SECTION_HEADING_LENGTH, {
    message: `El encabezado no puede exceder los ${MAX_SECTION_HEADING_LENGTH} caracteres`,
  })
  @IsNotHtml()
  heading!: string;

  @ApiProperty({
    description: 'Posición ordinal secuencial de la sección (1..N)',
    example: 1,
    minimum: 1,
  })
  @Type(() => Number)
  @IsInt({ message: 'El orden debe ser un número entero' })
  @Min(1, { message: 'El orden mínimo permitido es 1' })
  order!: number;

  @ApiProperty({
    description: 'Lista de bloques de contenido que componen la sección',
    type: () => [LegalBlockDto],
  })
  @IsArray({ message: 'Los bloques deben enviarse como un arreglo' })
  @ArrayMinSize(1, {
    message: 'La sección debe contener al menos 1 bloque de contenido',
  })
  @ValidateNested({ each: true })
  @Type(() => LegalBlockDto)
  blocks!: LegalBlockDto[];
}
