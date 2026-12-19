import { ApiProperty } from '@nestjs/swagger';
import { LegalSectionDto } from './legal-section.dto';

export class LegalDocumentHistoricalVersionDto {
  @ApiProperty({
    description: 'Tipo de documento legal (TERMS o PRIVACY)',
    enum: ['TERMS', 'PRIVACY'],
    example: 'TERMS',
  })
  documentType!: string;

  @ApiProperty({
    description: 'Identificador único y estable de la versión legal aceptada',
    example: 'cf929a8e-9d5a-4686-9d28-526342a3ec79',
  })
  versionId!: string;

  @ApiProperty({
    description:
      'Título descriptivo del documento legal en esta versión histórica',
    example: 'Términos y condiciones',
  })
  title!: string;

  @ApiProperty({
    description:
      'Fecha y hora UTC en la que fue publicada originalmente esta versión',
    example: '2026-11-18T18:00:00.000Z',
  })
  publishedAt!: string;

  @ApiProperty({
    description:
      'Secciones estructuradas completas que componen la versión histórica aceptada',
    type: () => [LegalSectionDto],
  })
  sections!: LegalSectionDto[];
}

export class LegalDocumentHistoricalVersionResponseDto {
  @ApiProperty({
    description: 'Indica el estado exitoso de la respuesta',
    example: true,
  })
  success!: boolean;

  @ApiProperty({
    description: 'Datos íntegros de la versión histórica consultada',
    type: () => LegalDocumentHistoricalVersionDto,
  })
  data!: LegalDocumentHistoricalVersionDto;
}
