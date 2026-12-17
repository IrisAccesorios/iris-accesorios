import { NotFoundException } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import * as crypto from 'crypto';
import { LegalDocumentStatus } from '../enums/legal-document.enum';
import { LegalSectionDto } from './legal-section.dto';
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
export class PublicPrivacyResponseDto {
  @ApiProperty({
    description: 'Identificador único de la versión publicada',
    example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec1',
  })
  versionId!: string;

  @ApiProperty({
    description: 'Título público del documento legal de Política de Privacidad',
    example: 'Política de Privacidad y Tratamiento de Datos Personales',
  })
  title!: string;

  @ApiProperty({
    description:
      'Secciones estructuradas publicadas para despliegue en storefront',
    type: () => [LegalSectionDto],
  })
  sections!: LegalSectionDto[];

  @ApiProperty({
    description: 'Timestamp UTC en que se publicó esta versión vigente',
    example: '2026-09-25T12:00:00.000Z',
  })
  publishedAt!: Date;

  /**
   * Mapea exclusivamente los datos públicos sanitizados a partir del snapshot publicado.
   * Prohíbe de forma absoluta exponer id, type, status, draftContent, lastUpdatedAt, createdAt ni datos internos.
   * Lanza NotFoundException si el documento no está en estado PUBLISHED o no tiene publishedContent.
   */
  static fromEntity(entity: ContentLegalDocument): PublicPrivacyResponseDto {
    if (
      entity.status !== LegalDocumentStatus.PUBLISHED ||
      !entity.publishedContent ||
      !entity.publishedAt
    ) {
      throw new NotFoundException(
        'La Política de Privacidad aún no ha sido publicada',
      );
    }

    const published = entity.publishedContent;
    const versionId =
      published.versionId ||
      crypto
        .createHash('sha256')
        .update(
          JSON.stringify({
            title: published.title,
            sections: published.sections,
          }),
        )
        .digest('hex')
        .substring(0, 16);

    return {
      versionId,
      title: published.title ?? '',
      sections: published.sections ?? [],
      publishedAt: entity.publishedAt,
    };
  }
}
