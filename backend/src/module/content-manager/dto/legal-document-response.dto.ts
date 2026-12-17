import { ApiProperty } from '@nestjs/swagger';
import {
  LegalDocumentType,
  LegalDocumentStatus,
} from '../enums/legal-document.enum';
import { ContentLegalDocument } from '../entities/content-legal-document.entity';

export class LegalDocumentResponseDto {
  @ApiProperty({
    description: 'UUID identificador del documento legal',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    enum: LegalDocumentType,
    description: 'Tipo de documento legal (TERMS o PRIVACY)',
    example: LegalDocumentType.TERMS,
  })
  type!: LegalDocumentType;

  @ApiProperty({
    enum: LegalDocumentStatus,
    description:
      'Estado de publicación del documento legal (DRAFT o PUBLISHED)',
    example: LegalDocumentStatus.DRAFT,
  })
  status!: LegalDocumentStatus;

  @ApiProperty({
    description: 'Contenido JSON estructurado en borrador',
    example: { title: 'Términos de Servicio', sections: [] },
  })
  draftContent!: Record<string, any>;

  @ApiProperty({
    description:
      'Contenido JSON estructurado publicado (null si nunca se ha publicado)',
    example: null,
    nullable: true,
  })
  publishedContent!: Record<string, any> | null;

  @ApiProperty({
    description: 'Fecha y hora en que se publicó por última vez',
    example: null,
    nullable: true,
  })
  publishedAt!: Date | null;

  @ApiProperty({
    description: 'Fecha y hora de última modificación',
    example: '2026-09-25T12:00:00.000Z',
  })
  lastUpdatedAt!: Date;

  @ApiProperty({
    description: 'Fecha y hora de creación del registro',
    example: '2026-09-25T12:00:00.000Z',
  })
  createdAt!: Date;

  static fromEntity(entity: ContentLegalDocument): LegalDocumentResponseDto {
    return {
      id: entity.id,
      type: entity.type,
      status: entity.status,
      draftContent: entity.draftContent,
      publishedContent: entity.publishedContent ?? null,
      publishedAt: entity.publishedAt ?? null,
      lastUpdatedAt: entity.lastUpdatedAt,
      createdAt: entity.createdAt,
    };
  }
}

export class LegalDocumentEnvelopeDto<T> {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty()
  data!: T;

  @ApiProperty({ example: '2026-09-25T18:30:00.000Z' })
  timestamp!: string;

  static wrap<T>(data: T): LegalDocumentEnvelopeDto<T> {
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
