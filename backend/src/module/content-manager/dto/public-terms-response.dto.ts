import { NotFoundException } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import * as crypto from 'crypto';
import { LegalDocumentStatus } from '../enums/legal-document.enum';
import { LegalSectionDto } from './legal-section.dto';
import { ContentLegalDocument } from '../entities/content-legal-document.entity';

export class PublicTermsResponseDto {
  @ApiProperty({
    description: 'Identificador único de la versión publicada',
    example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec1',
  })
  versionId!: string;

  @ApiProperty({
    description: 'Título público del documento legal de Términos y Condiciones',
    example: 'Términos y Condiciones Generales de Uso',
  })
  title!: string;

  @ApiProperty({
    description:
      'Secciones estructuradas publicadas para despliegue en storefront',
    type: () => [LegalSectionDto],
  })
  sections!: LegalSectionDto[];

  @ApiProperty({
    description: 'Fecha y hora en que se publicó esta versión',
    example: '2026-09-25T12:00:00.000Z',
  })
  publishedAt!: Date;

  /**
   * Mapea exclusivamente los datos públicos sanitizados a partir del snapshot publicado.
   * Prohíbe de forma absoluta exponer id, type, status, draftContent, lastUpdatedAt, createdAt ni datos internos.
   * Lanza NotFoundException si el documento no está en estado PUBLISHED o no tiene publishedContent.
   */
  static fromEntity(entity: ContentLegalDocument): PublicTermsResponseDto {
    if (
      entity.status !== LegalDocumentStatus.PUBLISHED ||
      !entity.publishedContent ||
      !entity.publishedAt
    ) {
      throw new NotFoundException(
        'Los Términos y Condiciones aún no han sido publicados',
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
