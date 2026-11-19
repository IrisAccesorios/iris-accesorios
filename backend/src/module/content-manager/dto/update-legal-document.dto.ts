import { IsDefined, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { LegalContentDto } from './legal-content.dto';

export class UpdateLegalDocumentDto {
  @ApiProperty({
    description: 'Estructura de contenido del documento legal',
    type: () => LegalContentDto,
  })
  @IsDefined({ message: 'El contenido del documento legal es obligatorio' })
  @ValidateNested()
  @Type(() => LegalContentDto)
  content!: LegalContentDto;
}
