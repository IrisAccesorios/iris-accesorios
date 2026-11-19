import {
  IsOptional,
  IsString,
  MaxLength,
  IsArray,
  ArrayMinSize,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MAX_LEGAL_TITLE_LENGTH } from '../constants/legal-document.constants';
import { IsNotHtml } from '../validators/is-not-html.validator';
import { IsValidSectionOrder } from '../validators/is-valid-section-order.validator';
import { LegalSectionDto } from './legal-section.dto';

export class LegalContentDto {
  @ApiPropertyOptional({
    description: 'Título general del documento legal',
    maxLength: MAX_LEGAL_TITLE_LENGTH,
    example: 'Términos y Condiciones de Uso del Servicio',
  })
  @IsOptional()
  @IsString({ message: 'El título debe ser una cadena de texto' })
  @MaxLength(MAX_LEGAL_TITLE_LENGTH, {
    message: `El título no puede exceder los ${MAX_LEGAL_TITLE_LENGTH} caracteres`,
  })
  @IsNotHtml()
  title?: string;

  @ApiProperty({
    description:
      'Arreglo de secciones que componen el documento con orden secuencial continuo',
    type: () => [LegalSectionDto],
  })
  @IsArray({ message: 'Las secciones deben enviarse como un arreglo' })
  @ArrayMinSize(1, { message: 'El documento debe contener al menos 1 sección' })
  @ValidateNested({ each: true })
  @Type(() => LegalSectionDto)
  @IsValidSectionOrder()
  sections!: LegalSectionDto[];
}
