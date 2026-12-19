import {
  LegalDocumentType,
  LegalDocumentStatus,
  LegalBlockType,
} from '../enums/legal-document.enum';
import { ContentLegalDocument } from './content-legal-document.entity';

describe('ContentLegalDocument Entity and Enums (*.spec.ts)', () => {
  describe('LegalDocumentType Enum', () => {
    it('debe definir exactamente los tipos de documento TERMS y PRIVACY', () => {
      expect(LegalDocumentType.TERMS).toBe('TERMS');
      expect(LegalDocumentType.PRIVACY).toBe('PRIVACY');
      expect(Object.values(LegalDocumentType)).toEqual(['TERMS', 'PRIVACY']);
    });
  });

  describe('LegalDocumentStatus Enum', () => {
    it('debe definir los estados DRAFT y PUBLISHED', () => {
      expect(LegalDocumentStatus.DRAFT).toBe('DRAFT');
      expect(LegalDocumentStatus.PUBLISHED).toBe('PUBLISHED');
      expect(Object.values(LegalDocumentStatus)).toEqual([
        'DRAFT',
        'PUBLISHED',
      ]);
    });
  });

  describe('LegalBlockType Enum', () => {
    it('debe definir los tipos de bloques PARAGRAPH, BULLET_LIST y NUMBERED_LIST', () => {
      expect(LegalBlockType.PARAGRAPH).toBe('PARAGRAPH');
      expect(LegalBlockType.BULLET_LIST).toBe('BULLET_LIST');
      expect(LegalBlockType.NUMBERED_LIST).toBe('NUMBERED_LIST');
      expect(Object.values(LegalBlockType)).toEqual([
        'PARAGRAPH',
        'BULLET_LIST',
        'NUMBERED_LIST',
      ]);
    });
  });

  describe('ContentLegalDocument Entity', () => {
    it('debe instanciarse correctamente con valores iniciales controlados', () => {
      const doc = new ContentLegalDocument();
      doc.id = 'a123e456-e89b-12d3-a456-426614174000';
      doc.type = LegalDocumentType.TERMS;
      doc.draftContent = { title: 'Términos del Servicio', sections: [] };
      doc.publishedContent = null;
      doc.status = LegalDocumentStatus.DRAFT;
      doc.publishedAt = null;
      doc.createdAt = new Date('2026-09-25T00:00:00Z');
      doc.lastUpdatedAt = new Date('2026-09-25T00:00:00Z');

      expect(doc.id).toBe('a123e456-e89b-12d3-a456-426614174000');
      expect(doc.type).toBe(LegalDocumentType.TERMS);
      expect(doc.draftContent).toEqual({
        title: 'Términos del Servicio',
        sections: [],
      });
      expect(doc.publishedContent).toBeNull();
      expect(doc.status).toBe(LegalDocumentStatus.DRAFT);
      expect(doc.publishedAt).toBeNull();
      expect(doc.lastUpdatedAt).toBeInstanceOf(Date);
      expect(doc.createdAt).toBeInstanceOf(Date);
    });
  });
});
