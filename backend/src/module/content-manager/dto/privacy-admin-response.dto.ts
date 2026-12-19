import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  LegalDocumentType,
  LegalDocumentStatus,
} from '../enums/legal-document.enum';
import { LegalContentDto } from './legal-content.dto';
import { ContentLegalDocument } from '../entities/content-legal-document.entity';

/**
 * DELIMITACIÓN DE ALCANCE ARQUITECTÓNICO (Subtareas 4, 5 y 6):
 * 1. El contenido de la Política de Privacidad (ámbitos de aplicación, datos personales,
 *    compras, garantías o referencias editoriales) es puramente textual dentro de la estructura
 *    JSONB; no existen validaciones rígidas ni enums sobre nombres de secciones.
 * 2. Está estrictamente prohibido crear tablas, campos o endpoints de aceptación, checkboxes,
 *    consentimiento de usuario o trazabilidad transaccional en este módulo (BE - CONT es
 *    exclusivamente el gestor de contenido CMS institucional).
 */
export class PrivacyAdminResponseDto {
  @ApiProperty({
    description:
      'UUID identificador del documento legal de Política de Privacidad',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  id!: string;

  @ApiProperty({
    enum: LegalDocumentType,
    description: 'Tipo de documento legal (siempre PRIVACY)',
    example: LegalDocumentType.PRIVACY,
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
      'Timestamp UTC de la última publicación efectiva realizada (null si nunca se ha publicado)',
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
  static fromEntity(entity: ContentLegalDocument): PrivacyAdminResponseDto {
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

export class PrivacyEnvelopeDto<T> {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty()
  data!: T;

  @ApiProperty({ example: '2026-09-25T18:30:00.000Z' })
  timestamp!: string;

  static wrap<T>(data: T): PrivacyEnvelopeDto<T> {
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
