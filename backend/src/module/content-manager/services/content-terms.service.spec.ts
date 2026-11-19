import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { NotFoundException, ConflictException, Logger } from '@nestjs/common';
import { ContentTermsService } from './content-terms.service';
import { ContentLegalDocument } from '../entities/content-legal-document.entity';
import {
  LegalDocumentType,
  LegalDocumentStatus,
  LegalBlockType,
} from '../enums/legal-document.enum';
import { AuditService } from './audit.service';
import { UpdateLegalDocumentDto } from '../dto/update-legal-document.dto';
import { CurrentUserContext } from '../interfaces/user-context.interface';

describe('ContentTermsService (*.spec.ts)', () => {
  let service: ContentTermsService;
  let legalDocRepository: jest.Mocked<
    Partial<Repository<ContentLegalDocument>>
  >;
  let dataSource: jest.Mocked<Partial<DataSource>>;
  let auditService: jest.Mocked<Partial<AuditService>>;
  let mockQueryRunner: any;
  let mockQueryBuilder: any;

  const mockUserContext: CurrentUserContext = {
    userId: 'admin-uuid-1',
    email: 'admin@enterprise.com',
    ipAddress: '192.168.1.200',
    roles: ['ADMIN'],
  };

  const createMockDocument = (
    overrides?: Partial<ContentLegalDocument>,
  ): ContentLegalDocument => {
    const doc = new ContentLegalDocument();
    doc.id = '770e8400-e29b-41d4-a716-446655440000';
    doc.type = LegalDocumentType.TERMS;
    doc.status = LegalDocumentStatus.DRAFT;
    doc.draftContent = {
      title: 'Términos y Condiciones Borrador',
      sections: [
        {
          heading: '1. Introducción',
          order: 1,
          blocks: [
            {
              type: LegalBlockType.PARAGRAPH,
              text: 'Texto de introducción válido.',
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

  beforeEach(async () => {
    mockQueryBuilder = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };

    mockQueryRunner = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      manager: {
        createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
        save: jest
          .fn()
          .mockImplementation((entityClass, entity) => Promise.resolve(entity)),
      },
    };

    dataSource = {
      createQueryRunner: jest.fn().mockReturnValue(mockQueryRunner),
    };

    legalDocRepository = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContentTermsService,
        { provide: DataSource, useValue: dataSource },
        {
          provide: getRepositoryToken(ContentLegalDocument),
          useValue: legalDocRepository,
        },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<ContentTermsService>(ContentTermsService);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  describe('getAdminTerms', () => {
    it('debe retornar TermsAdminResponseDto exponiendo draftContent y metadatos cuando existe', async () => {
      const mockDoc = createMockDocument();
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(mockDoc);

      const result = await service.getAdminTerms();

      expect(legalDocRepository.findOne).toHaveBeenCalledWith({
        where: { type: LegalDocumentType.TERMS },
      });
      expect(result.id).toBe(mockDoc.id);
      expect(result.type).toBe(LegalDocumentType.TERMS);
      expect(result.status).toBe(LegalDocumentStatus.DRAFT);
      expect(result.draftContent).toEqual(mockDoc.draftContent);
      expect(result.publishedAt).toBeNull();
      expect(result.lastUpdatedAt).toEqual(mockDoc.lastUpdatedAt);
      expect(result.createdAt).toEqual(mockDoc.createdAt);
    });

    it('debe lanzar NotFoundException si el documento no está inicializado en la BD', async () => {
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.getAdminTerms()).rejects.toThrow(NotFoundException);
      await expect(service.getAdminTerms()).rejects.toThrow(
        'Documento de Términos y Condiciones no inicializado',
      );
    });
  });

  describe('Test 1 (Aislamiento de edición)', () => {
    it('debe verificar que updateTermsDraft modifique draftContent sin alterar publishedContent ni publishedAt', async () => {
      const existingDoc = createMockDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedContent: { title: 'Versión Anterior', sections: [] },
        publishedAt: new Date('2026-09-01T00:00:00Z'),
      });
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(existingDoc);

      const dto: UpdateLegalDocumentDto = {
        content: {
          title: 'Nuevo Título de Borrador',
          sections: [
            {
              heading: '1. Nueva Sección',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: 'Nuevo texto de borrador.',
                },
              ],
            },
          ],
        },
      };

      const result = await service.updateTermsDraft(dto, mockUserContext);

      expect(existingDoc.draftContent).toEqual(dto.content);
      expect(existingDoc.status).toBe(LegalDocumentStatus.PUBLISHED);
      expect(existingDoc.publishedContent).toEqual({
        title: 'Versión Anterior',
        sections: [],
      });
      expect(existingDoc.publishedAt).toEqual(new Date('2026-09-01T00:00:00Z'));

      expect(legalDocRepository.save).toHaveBeenCalledWith(existingDoc);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'UPDATE_TERMS_DRAFT',
          resource: 'content_legal_document',
          resourceId: existingDoc.id,
          userContext: mockUserContext,
          metadata: expect.objectContaining({
            documentType: LegalDocumentType.TERMS,
            draftContentHashSha256: expect.any(String),
            sectionsCount: 1,
          }),
        }),
      );
      expect(result.draftContent.title).toBe('Nuevo Título de Borrador');
    });

    it('debe lanzar NotFoundException si el documento no existe durante la actualización de borrador', async () => {
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(null);

      const dto: UpdateLegalDocumentDto = {
        content: { title: 'Test', sections: [] },
      };

      await expect(
        service.updateTermsDraft(dto, mockUserContext),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('Test 2 (Publicación sin contenido / 409)', () => {
    it('debe verificar que publishTerms lance ConflictException (409) y ejecute rollback si draftContent.sections está vacío', async () => {
      const invalidDoc = createMockDocument({
        draftContent: { title: 'Sin Secciones', sections: [] },
      });
      mockQueryBuilder.getOne.mockResolvedValue(invalidDoc);

      await expect(service.publishTerms(mockUserContext)).rejects.toThrow(
        ConflictException,
      );
      await expect(service.publishTerms(mockUserContext)).rejects.toThrow(
        'No se pueden publicar Términos y Condiciones vacíos o sin secciones válidas',
      );

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
      expect(mockQueryRunner.commitTransaction).not.toHaveBeenCalled();
    });

    it('debe verificar que publishTerms lance ConflictException (409) y ejecute rollback si una sección no contiene texto útil', async () => {
      const invalidDoc = createMockDocument({
        draftContent: {
          title: 'Términos',
          sections: [
            {
              heading: '1. Sección Vacía',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: '   ', // Solo espacios
                },
              ],
            },
          ],
        },
      });
      mockQueryBuilder.getOne.mockResolvedValue(invalidDoc);

      await expect(service.publishTerms(mockUserContext)).rejects.toThrow(
        ConflictException,
      );
      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });
  });

  describe('Test 3 (Publicación exitosa)', () => {
    it('debe verificar que publishTerms use pessimistic_write, copie draftContent a publishedContent con clonación profunda, actualice el estado a PUBLISHED y defina publishedAt', async () => {
      const existingDoc = createMockDocument();
      mockQueryBuilder.getOne.mockResolvedValue(existingDoc);

      await service.publishTerms(mockUserContext);

      expect(dataSource.createQueryRunner).toHaveBeenCalled();
      expect(mockQueryRunner.connect).toHaveBeenCalled();
      expect(mockQueryRunner.startTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.manager.createQueryBuilder).toHaveBeenCalledWith(
        ContentLegalDocument,
        'legalDoc',
      );
      expect(mockQueryBuilder.setLock).toHaveBeenCalledWith(
        'pessimistic_write',
      );
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'legalDoc.type = :type',
        { type: LegalDocumentType.TERMS },
      );

      expect(existingDoc.status).toBe(LegalDocumentStatus.PUBLISHED);
      expect(existingDoc.publishedAt).toBeInstanceOf(Date);
      expect(existingDoc.publishedContent).toEqual(
        expect.objectContaining(existingDoc.draftContent),
      );
      expect(existingDoc.publishedContent.versionId).toBeDefined();
      expect(existingDoc.publishedContent).not.toBe(existingDoc.draftContent);

      expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(
        ContentLegalDocument,
        existingDoc,
      );
      expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();

      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PUBLISH_TERMS',
          resource: 'content_legal_document',
          resourceId: existingDoc.id,
          userContext: mockUserContext,
          metadata: expect.objectContaining({
            documentType: LegalDocumentType.TERMS,
            publishedAtUtc: expect.any(String),
            publishedSnapshotHashSha256: expect.any(String),
          }),
        }),
      );
    });

    it('debe hacer rollback y liberar runner si falla la persistencia en DB', async () => {
      const existingDoc = createMockDocument();
      mockQueryBuilder.getOne.mockResolvedValue(existingDoc);
      mockQueryRunner.manager.save.mockRejectedValue(
        new Error('DB Deadlock Detected'),
      );

      await expect(service.publishTerms(mockUserContext)).rejects.toThrow(
        'DB Deadlock Detected',
      );

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });

    it('debe lanzar NotFoundException si el documento no existe durante la transacción', async () => {
      mockQueryBuilder.getOne.mockResolvedValue(null);

      await expect(service.publishTerms(mockUserContext)).rejects.toThrow(
        NotFoundException,
      );
      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });
  });

  describe('Test 4 (Consulta pública no publicada / 404)', () => {
    it('debe verificar que getPublicTerms lance NotFoundException (404) si el documento está en DRAFT', async () => {
      const draftDoc = createMockDocument({
        status: LegalDocumentStatus.DRAFT,
        publishedContent: null,
      });
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(draftDoc);

      await expect(service.getPublicTerms()).rejects.toThrow(NotFoundException);
      await expect(service.getPublicTerms()).rejects.toThrow(
        'Los Términos y Condiciones aún no han sido publicados',
      );
    });

    it('debe verificar que getPublicTerms lance NotFoundException si el documento no existe en base de datos', async () => {
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.getPublicTerms()).rejects.toThrow(NotFoundException);
      await expect(service.getPublicTerms()).rejects.toThrow(
        'Los Términos y Condiciones aún no han sido publicados',
      );
    });
  });

  describe('Test 5 (Consulta pública publicada)', () => {
    it('debe verificar que getPublicTerms exponga exclusivamente publishedContent y no filtre ningún campo administrativo ni draftContent', async () => {
      const publishedDoc = createMockDocument({
        status: LegalDocumentStatus.PUBLISHED,
        draftContent: { title: 'Borrador Confidencial', sections: [] },
        publishedContent: {
          title: 'Términos y Condiciones Vigentes',
          sections: [
            {
              heading: '1. Términos Públicos',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: 'Texto público de términos.',
                },
              ],
            },
          ],
        },
        publishedAt: new Date('2026-09-25T12:00:00Z'),
      });
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(publishedDoc);

      const result = await service.getPublicTerms();

      expect(legalDocRepository.findOne).toHaveBeenCalledWith({
        where: { type: LegalDocumentType.TERMS },
      });
      expect(result.title).toBe('Términos y Condiciones Vigentes');
      expect(result.sections).toHaveLength(1);
      expect(result.publishedAt).toEqual(publishedDoc.publishedAt);

      expect((result as any).id).toBeUndefined();
      expect((result as any).type).toBeUndefined();
      expect((result as any).status).toBeUndefined();
      expect((result as any).draftContent).toBeUndefined();
      expect((result as any).lastUpdatedAt).toBeUndefined();
      expect((result as any).createdAt).toBeUndefined();
    });
  });
});
