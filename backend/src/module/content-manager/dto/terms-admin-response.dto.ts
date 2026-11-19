import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  LegalDocumentType,
  LegalDocumentStatus,
} from '../enums/legal-document.enum';
import { LegalContentDto } from './legal-content.dto';
import { ContentLegalDocument } from '../entities/content-legal-document.entity';

export class TermsAdminResponseDto {
  @ApiProperty({
    description: 'UUID identificador del documento legal de términos',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    enum: LegalDocumentType,
    description: 'Tipo de documento legal (siempre TERMS)',
    example: LegalDocumentType.TERMS,
  })
  type!: LegalDocumentType;

  @ApiProperty({
    enum: LegalDocumentStatus,
    description: 'Estado del documento (DRAFT o PUBLISHED)',
    example: LegalDocumentStatus.DRAFT,
  })
  status!: LegalDocumentStatus;

  @ApiProperty({
    description:
      'Snapshot actual del borrador (draftContent). El endpoint administrativo siempre expone el borrador.',
    type: () => LegalContentDto,
  })
  draftContent!: LegalContentDto;

  @ApiPropertyOptional({
    description:
      'Fecha y hora de la última publicación realizada (null si nunca se ha publicado)',
    example: null,
    nullable: true,
  })
  publishedAt!: Date | null;

  @ApiProperty({
    description: 'Fecha y hora de última modificación del borrador',
    example: '2026-09-25T12:00:00.000Z',
  })
  lastUpdatedAt!: Date;

  @ApiProperty({
    description: 'Fecha y hora de creación del registro',
    example: '2026-09-25T12:00:00.000Z',
  })
  createdAt!: Date;

  /**
   * Mapea desde la entidad ContentLegalDocument garantizando que draftContent
   * siempre refleje el snapshot de borrador y nunca sea sustituido por publishedContent.
   */
  static fromEntity(entity: ContentLegalDocument): TermsAdminResponseDto {
    return {
      id: entity.id,
      type: entity.type,
      status: entity.status,
      draftContent: entity.draftContent as LegalContentDto,
      publishedAt: entity.publishedAt ?? null,
      lastUpdatedAt: entity.lastUpdatedAt,
      createdAt: entity.createdAt,
    };
  }
}

export class TermsEnvelopeDto<T> {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty()
  data!: T;

  @ApiProperty({ example: '2026-09-25T18:30:00.000Z' })
  timestamp!: string;

  static wrap<T>(data: T): TermsEnvelopeDto<T> {
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
