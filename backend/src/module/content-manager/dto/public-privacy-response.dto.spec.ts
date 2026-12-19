import { NotFoundException } from '@nestjs/common';
import {
  LegalDocumentType,
  LegalDocumentStatus,
  LegalBlockType,
} from '../enums/legal-document.enum';
import { ContentLegalDocument } from '../entities/content-legal-document.entity';
import { PrivacyAdminResponseDto } from './privacy-admin-response.dto';
import { PublicPrivacyResponseDto } from './public-privacy-response.dto';

describe('Privacy Response DTOs (*.spec.ts)', () => {
  const createMockLegalDocument = (
    overrides?: Partial<ContentLegalDocument>,
  ): ContentLegalDocument => {
    const doc = new ContentLegalDocument();
    doc.id = '880e8400-e29b-41d4-a716-446655440001';
    doc.type = LegalDocumentType.PRIVACY;
    doc.status = LegalDocumentStatus.DRAFT;
    doc.draftContent = {
      title: 'Política de Privacidad en Borrador',
      sections: [
        {
          heading: '1. Tratamiento de Datos Personales',
          order: 1,
          blocks: [
            {
              type: LegalBlockType.PARAGRAPH,
              text: 'Texto de prueba de política de privacidad en borrador.',
            },
          ],
        },
      ],
    };
    doc.publishedContent = null;
    doc.publishedAt = null;
    doc.lastUpdatedAt = new Date('2026-09-25T10:00:00Z');
    doc.createdAt = new Date('2026-09-24T10:00:00Z');

    return Object.assign(doc, overrides);
  };

  describe('PrivacyAdminResponseDto', () => {
    it('debe exponer el borrador (draftContent) y todos los metadatos administrativos', () => {
      const entity = createMockLegalDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedContent: {
          title: 'Política de Privacidad Publicada',
          sections: [],
        },
        publishedAt: new Date('2026-09-25T11:00:00Z'),
      });

      const dto = PrivacyAdminResponseDto.fromEntity(entity);

      expect(dto.id).toBe(entity.id);
      expect(dto.type).toBe(LegalDocumentType.PRIVACY);
      expect(dto.status).toBe(LegalDocumentStatus.PUBLISHED);
      expect(dto.draftContent).toEqual(entity.draftContent);
      expect(dto.draftContent.title).toBe('Política de Privacidad en Borrador');
      expect((dto as any).publishedContent).toBeUndefined();
      expect(dto.publishedAt).toEqual(entity.publishedAt);
      expect(dto.lastUpdatedAt).toEqual(entity.lastUpdatedAt);
      expect(dto.createdAt).toEqual(entity.createdAt);
    });

    it('el endpoint administrativo nunca debe sustituir draftContent por publishedContent', () => {
      const entity = createMockLegalDocument({
        draftContent: {
          title: 'Borrador Modificado de Privacidad',
          sections: [],
        },
        publishedContent: { title: 'Versión Anterior Publicada', sections: [] },
        status: LegalDocumentStatus.PUBLISHED,
      });

      const dto = PrivacyAdminResponseDto.fromEntity(entity);

      expect(dto.draftContent.title).toBe('Borrador Modificado de Privacidad');
      expect(dto.draftContent.title).not.toBe('Versión Anterior Publicada');
    });
  });

  describe('PublicPrivacyResponseDto', () => {
    it('debe exponer exclusivamente title, sections y publishedAt a partir de publishedContent', () => {
      const entity = createMockLegalDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedContent: {
          title: 'Política de Privacidad Vigente',
          sections: [
            {
              heading: '1. Recolección de Información',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: 'Recopilamos únicamente datos necesarios para la prestación del servicio.',
                },
              ],
            },
          ],
        },
        publishedAt: new Date('2026-09-25T12:00:00Z'),
      });

      const dto = PublicPrivacyResponseDto.fromEntity(entity);

      expect(dto.title).toBe('Política de Privacidad Vigente');
      expect(dto.sections).toHaveLength(1);
      expect(dto.sections[0].heading).toBe('1. Recolección de Información');
      expect(dto.publishedAt).toEqual(entity.publishedAt);

      expect((dto as any).id).toBeUndefined();
      expect((dto as any).type).toBeUndefined();
      expect((dto as any).status).toBeUndefined();
      expect((dto as any).draftContent).toBeUndefined();
      expect((dto as any).lastUpdatedAt).toBeUndefined();
      expect((dto as any).createdAt).toBeUndefined();
    });

    it('debe lanzar NotFoundException si el estado del documento no es PUBLISHED', () => {
      const entity = createMockLegalDocument({
        status: LegalDocumentStatus.DRAFT,
        publishedContent: { title: 'Privacidad', sections: [] },
        publishedAt: new Date(),
      });

      expect(() => PublicPrivacyResponseDto.fromEntity(entity)).toThrow(
        NotFoundException,
      );
      expect(() => PublicPrivacyResponseDto.fromEntity(entity)).toThrow(
        'La Política de Privacidad aún no ha sido publicada',
      );
    });

    it('debe lanzar NotFoundException si publishedContent es null', () => {
      const entity = createMockLegalDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedContent: null,
        publishedAt: new Date(),
      });

      expect(() => PublicPrivacyResponseDto.fromEntity(entity)).toThrow(
        NotFoundException,
      );
      expect(() => PublicPrivacyResponseDto.fromEntity(entity)).toThrow(
        'La Política de Privacidad aún no ha sido publicada',
      );
    });

    it('debe lanzar NotFoundException si publishedAt es null', () => {
      const entity = createMockLegalDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedContent: { title: 'Privacidad', sections: [] },
        publishedAt: null,
      });

      expect(() => PublicPrivacyResponseDto.fromEntity(entity)).toThrow(
        NotFoundException,
      );
      expect(() => PublicPrivacyResponseDto.fromEntity(entity)).toThrow(
        'La Política de Privacidad aún no ha sido publicada',
      );
    });
  });
});
