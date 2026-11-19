import { NotFoundException } from '@nestjs/common';
import {
  LegalDocumentType,
  LegalDocumentStatus,
  LegalBlockType,
} from '../enums/legal-document.enum';
import { ContentLegalDocument } from '../entities/content-legal-document.entity';
import { TermsAdminResponseDto } from './terms-admin-response.dto';
import { PublicTermsResponseDto } from './public-terms-response.dto';

describe('Terms Response DTOs (*.spec.ts)', () => {
  const createMockLegalDocument = (
    overrides?: Partial<ContentLegalDocument>,
  ): ContentLegalDocument => {
    const doc = new ContentLegalDocument();
    doc.id = '770e8400-e29b-41d4-a716-446655440000';
    doc.type = LegalDocumentType.TERMS;
    doc.status = LegalDocumentStatus.DRAFT;
    doc.draftContent = {
      title: 'Términos en Borrador',
      sections: [
        {
          heading: '1. Introducción Borrador',
          order: 1,
          blocks: [
            {
              type: LegalBlockType.PARAGRAPH,
              text: 'Texto de prueba de borrador.',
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

  describe('TermsAdminResponseDto', () => {
    it('debe exponer el borrador (draftContent) y todos los metadatos administrativos', () => {
      const entity = createMockLegalDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedContent: {
          title: 'Términos Publicados',
          sections: [],
        },
        publishedAt: new Date('2026-09-25T11:00:00Z'),
      });

      const dto = TermsAdminResponseDto.fromEntity(entity);

      expect(dto.id).toBe(entity.id);
      expect(dto.type).toBe(LegalDocumentType.TERMS);
      expect(dto.status).toBe(LegalDocumentStatus.PUBLISHED);
      expect(dto.draftContent).toEqual(entity.draftContent);
      expect(dto.draftContent.title).toBe('Términos en Borrador');
      expect((dto as any).publishedContent).toBeUndefined();
      expect(dto.publishedAt).toEqual(entity.publishedAt);
      expect(dto.lastUpdatedAt).toEqual(entity.lastUpdatedAt);
      expect(dto.createdAt).toEqual(entity.createdAt);
    });

    it('el endpoint administrativo nunca debe sustituir draftContent por publishedContent', () => {
      const entity = createMockLegalDocument({
        draftContent: { title: 'Borrador Modificado', sections: [] },
        publishedContent: { title: 'Versión Anterior Publicada', sections: [] },
        status: LegalDocumentStatus.PUBLISHED,
      });

      const dto = TermsAdminResponseDto.fromEntity(entity);

      expect(dto.draftContent.title).toBe('Borrador Modificado');
      expect(dto.draftContent.title).not.toBe('Versión Anterior Publicada');
    });
  });

  describe('PublicTermsResponseDto', () => {
    it('debe exponer exclusivamente title, sections y publishedAt a partir de publishedContent', () => {
      const entity = createMockLegalDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedContent: {
          title: 'Términos y Condiciones Vigentes',
          sections: [
            {
              heading: '1. Aceptación',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: 'Al acceder al sitio aceptas estos términos.',
                },
              ],
            },
          ],
        },
        publishedAt: new Date('2026-09-25T12:00:00Z'),
      });

      const dto = PublicTermsResponseDto.fromEntity(entity);

      expect(dto.title).toBe('Términos y Condiciones Vigentes');
      expect(dto.sections).toHaveLength(1);
      expect(dto.sections[0].heading).toBe('1. Aceptación');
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
        publishedContent: { title: 'Términos', sections: [] },
        publishedAt: new Date(),
      });

      expect(() => PublicTermsResponseDto.fromEntity(entity)).toThrow(
        NotFoundException,
      );
      expect(() => PublicTermsResponseDto.fromEntity(entity)).toThrow(
        'Los Términos y Condiciones aún no han sido publicados',
      );
    });

    it('debe lanzar NotFoundException si publishedContent es null', () => {
      const entity = createMockLegalDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedContent: null,
        publishedAt: new Date(),
      });

      expect(() => PublicTermsResponseDto.fromEntity(entity)).toThrow(
        NotFoundException,
      );
      expect(() => PublicTermsResponseDto.fromEntity(entity)).toThrow(
        'Los Términos y Condiciones aún no han sido publicados',
      );
    });

    it('debe lanzar NotFoundException si publishedAt es null', () => {
      const entity = createMockLegalDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedContent: { title: 'Términos', sections: [] },
        publishedAt: null,
      });

      expect(() => PublicTermsResponseDto.fromEntity(entity)).toThrow(
        NotFoundException,
      );
      expect(() => PublicTermsResponseDto.fromEntity(entity)).toThrow(
        'Los Términos y Condiciones aún no han sido publicados',
      );
    });
  });
});
