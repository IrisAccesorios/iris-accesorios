import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { NotFoundException, ConflictException, Logger } from '@nestjs/common';
import { ContentPrivacyService } from './content-privacy.service';
import { ContentLegalDocument } from '../entities/content-legal-document.entity';
import {
  LegalDocumentType,
  LegalDocumentStatus,
  LegalBlockType,
} from '../enums/legal-document.enum';
import { AuditService } from './audit.service';
import { UpdateLegalDocumentDto } from '../dto/update-legal-document.dto';
import { CurrentUserContext } from '../interfaces/user-context.interface';

describe('ContentPrivacyService (*.spec.ts)', () => {
  let service: ContentPrivacyService;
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
    doc.id = '880e8400-e29b-41d4-a716-446655440001';
    doc.type = LegalDocumentType.PRIVACY;
    doc.status = LegalDocumentStatus.DRAFT;
    doc.draftContent = {
      title: 'Política de Privacidad Borrador',
      sections: [
        {
          heading: '1. Recolección de Datos',
          order: 1,
          blocks: [
            {
              type: LegalBlockType.PARAGRAPH,
              text: 'Texto de privacidad válido.',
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
        ContentPrivacyService,
        { provide: DataSource, useValue: dataSource },
        {
          provide: getRepositoryToken(ContentLegalDocument),
          useValue: legalDocRepository,
        },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<ContentPrivacyService>(ContentPrivacyService);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  describe('getAdminPrivacy', () => {
    it('debe retornar PrivacyAdminResponseDto exponiendo draftContent y metadatos cuando existe', async () => {
      const mockDoc = createMockDocument();
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(mockDoc);

      const result = await service.getAdminPrivacy();

      expect(legalDocRepository.findOne).toHaveBeenCalledWith({
        where: { type: LegalDocumentType.PRIVACY },
      });
      expect(result.id).toBe(mockDoc.id);
      expect(result.type).toBe(LegalDocumentType.PRIVACY);
      expect(result.status).toBe(LegalDocumentStatus.DRAFT);
      expect(result.draftContent).toEqual(mockDoc.draftContent);
      expect(result.publishedAt).toBeNull();
      expect(result.lastUpdatedAt).toEqual(mockDoc.lastUpdatedAt);
      expect(result.createdAt).toEqual(mockDoc.createdAt);
    });

    it('debe lanzar NotFoundException si el documento no está inicializado en la BD', async () => {
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.getAdminPrivacy()).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.getAdminPrivacy()).rejects.toThrow(
        'Documento de Política de Privacidad no inicializado',
      );
    });
  });

  describe('updatePrivacyDraft', () => {
    it('Test 1 (Aislamiento de edición): debe actualizar draftContent y lastUpdatedAt sin alterar publishedContent ni publishedAt', async () => {
      const existingDoc = createMockDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedContent: {
          title: 'Versión Anterior Publicada',
          sections: [
            {
              heading: '1. Sección Antigua',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: 'Texto publicado intocable.',
                },
              ],
            },
          ],
        },
        publishedAt: new Date('2026-09-01T00:00:00Z'),
      });
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(existingDoc);

      const dto: UpdateLegalDocumentDto = {
        content: {
          title: 'Nuevo Título de Política de Privacidad',
          sections: [
            {
              heading: '1. Tratamiento de Datos',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: 'Texto de privacidad actualizado en borrador.',
                },
              ],
            },
          ],
        },
      };

      const result = await service.updatePrivacyDraft(dto, mockUserContext);

      expect(existingDoc.draftContent).toEqual(dto.content);
      expect(existingDoc.status).toBe(LegalDocumentStatus.PUBLISHED);
      expect(existingDoc.publishedContent).toEqual({
        title: 'Versión Anterior Publicada',
        sections: [
          {
            heading: '1. Sección Antigua',
            order: 1,
            blocks: [
              {
                type: LegalBlockType.PARAGRAPH,
                text: 'Texto publicado intocable.',
              },
            ],
          },
        ],
      });
      expect(existingDoc.publishedAt).toEqual(new Date('2026-09-01T00:00:00Z'));

      expect(legalDocRepository.save).toHaveBeenCalledWith(existingDoc);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'UPDATE_PRIVACY_DRAFT',
          resource: 'content_legal_document',
          resourceId: existingDoc.id,
          userContext: mockUserContext,
          metadata: expect.objectContaining({
            documentType: LegalDocumentType.PRIVACY,
            draftContentHashSha256: expect.any(String),
            sectionsCount: 1,
          }),
        }),
      );
      expect(result.draftContent.title).toBe(
        'Nuevo Título de Política de Privacidad',
      );
    });

    it('debe lanzar NotFoundException si el documento no existe durante la actualización de borrador', async () => {
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(null);

      const dto: UpdateLegalDocumentDto = {
        content: { title: 'Test', sections: [] },
      };

      await expect(
        service.updatePrivacyDraft(dto, mockUserContext),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('publishPrivacy', () => {
    it('Test 2 (Publicación sin contenido / 409): debe lanzar ConflictException (409) y ejecutar rollback si draftContent.sections está vacío o carece de contenido útil', async () => {
      const invalidDoc = createMockDocument({
        draftContent: { title: 'Sin Secciones', sections: [] },
      });
      mockQueryBuilder.getOne.mockResolvedValue(invalidDoc);

      await expect(service.publishPrivacy(mockUserContext)).rejects.toThrow(
        ConflictException,
      );
      await expect(service.publishPrivacy(mockUserContext)).rejects.toThrow(
        'No se puede publicar una Política de Privacidad vacía o sin secciones válidas',
      );

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
      expect(mockQueryRunner.commitTransaction).not.toHaveBeenCalled();
    });

    it('debe abortar con rollback y ConflictException si una sección no contiene bloques útiles', async () => {
      const invalidDoc = createMockDocument({
        draftContent: {
          title: 'Privacidad',
          sections: [
            {
              heading: '1. Sección Vacía',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: '   ', // Solo espacios en blanco
                },
              ],
            },
          ],
        },
      });
      mockQueryBuilder.getOne.mockResolvedValue(invalidDoc);

      await expect(service.publishPrivacy(mockUserContext)).rejects.toThrow(
        ConflictException,
      );
      await expect(service.publishPrivacy(mockUserContext)).rejects.toThrow(
        'No se puede publicar una Política de Privacidad vacía o sin secciones válidas',
      );

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });

    it('Test 3 (Publicación exitosa y actualización de publishedAt): debe adquirir bloqueo con pessimistic_write, clonar draftContent hacia publishedContent, establecer PUBLISHED y actualizar publishedAt UTC', async () => {
      const existingDoc = createMockDocument();
      mockQueryBuilder.getOne.mockResolvedValue(existingDoc);

      await service.publishPrivacy(mockUserContext);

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
        { type: LegalDocumentType.PRIVACY },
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
          action: 'PUBLISH_PRIVACY',
          resource: 'content_legal_document',
          resourceId: existingDoc.id,
          userContext: mockUserContext,
          metadata: expect.objectContaining({
            documentType: LegalDocumentType.PRIVACY,
            publishedAtUtc: expect.any(String),
            publishedSnapshotHashSha256: expect.any(String),
          }),
        }),
      );
    });

    it('Test 4 (Republish actualiza fecha): debe actualizar publishedAt con la nueva fecha UTC al volver a publicar un documento ya en PUBLISHED', async () => {
      const oldPublicationDate = new Date('2026-01-01T00:00:00Z');
      const alreadyPublishedDoc = createMockDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedAt: oldPublicationDate,
        publishedContent: {
          title: 'Versión Anterior',
          sections: [
            {
              heading: '1. Sección Antigua',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: 'Texto anterior.',
                },
              ],
            },
          ],
        },
        draftContent: {
          title: 'Nueva Política de Privacidad 2026',
          sections: [
            {
              heading: '1. Tratamiento Renovado',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: 'Texto nuevo y actualizado.',
                },
              ],
            },
          ],
        },
      });
      mockQueryBuilder.getOne.mockResolvedValue(alreadyPublishedDoc);

      await service.publishPrivacy(mockUserContext);

      expect(alreadyPublishedDoc.status).toBe(LegalDocumentStatus.PUBLISHED);
      expect(alreadyPublishedDoc.publishedAt).toBeInstanceOf(Date);
      expect(alreadyPublishedDoc.publishedAt).not.toEqual(oldPublicationDate);
      expect(alreadyPublishedDoc.publishedAt!.getTime()).toBeGreaterThan(
        oldPublicationDate.getTime(),
      );
      expect(alreadyPublishedDoc.publishedContent).toEqual(
        expect.objectContaining(alreadyPublishedDoc.draftContent),
      );
      expect(alreadyPublishedDoc.publishedContent.versionId).toBeDefined();
      expect(alreadyPublishedDoc.publishedContent._versionHistory).toHaveLength(
        1,
      );
      expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });

    it('debe hacer rollback y liberar runner si falla la persistencia en DB', async () => {
      const existingDoc = createMockDocument();
      mockQueryBuilder.getOne.mockResolvedValue(existingDoc);
      mockQueryRunner.manager.save.mockRejectedValue(
        new Error('DB Connection Timeout'),
      );

      await expect(service.publishPrivacy(mockUserContext)).rejects.toThrow(
        'DB Connection Timeout',
      );

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });

    it('debe lanzar NotFoundException si el documento no existe durante la transacción', async () => {
      mockQueryBuilder.getOne.mockResolvedValue(null);

      await expect(service.publishPrivacy(mockUserContext)).rejects.toThrow(
        NotFoundException,
      );
      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });
  });

  describe('getPublicPrivacy', () => {
    it('Test 5 (Consulta pública no publicada / 404): debe lanzar NotFoundException (404) si el documento está en DRAFT o publishedContent es null', async () => {
      const draftDoc = createMockDocument({
        status: LegalDocumentStatus.DRAFT,
        publishedContent: null,
        publishedAt: null,
      });
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(draftDoc);

      await expect(service.getPublicPrivacy()).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.getPublicPrivacy()).rejects.toThrow(
        'La Política de Privacidad aún no ha sido publicada',
      );

      const corruptedDoc = createMockDocument({
        status: LegalDocumentStatus.PUBLISHED,
        publishedContent: null,
        publishedAt: new Date(),
      });
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(corruptedDoc);

      await expect(service.getPublicPrivacy()).rejects.toThrow(
        NotFoundException,
      );
    });

    it('debe lanzar NotFoundException si el documento no existe en base de datos', async () => {
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.getPublicPrivacy()).rejects.toThrow(
        NotFoundException,
      );
    });

    it('Test 6 (Consulta pública publicada): debe retornar exclusivamente publishedContent y publishedAt, sin exponer metadatos administrativos ni draftContent', async () => {
      const publishedDoc = createMockDocument({
        status: LegalDocumentStatus.PUBLISHED,
        draftContent: {
          title: 'Título Borrador Privado No Público',
          sections: [
            {
              heading: 'Borrador Confidencial',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: 'Texto confidencial de borrador',
                },
              ],
            },
          ],
        },
        publishedContent: {
          title: 'Política de Privacidad Vigente',
          sections: [
            {
              heading: '1. Datos Personales',
              order: 1,
              blocks: [
                {
                  type: LegalBlockType.PARAGRAPH,
                  text: 'Texto público de privacidad.',
                },
              ],
            },
          ],
        },
        publishedAt: new Date('2026-09-25T12:00:00Z'),
      });
      (legalDocRepository.findOne as jest.Mock).mockResolvedValue(publishedDoc);

      const result = await service.getPublicPrivacy();

      expect(legalDocRepository.findOne).toHaveBeenCalledWith({
        where: { type: LegalDocumentType.PRIVACY },
      });
      expect(result.title).toBe('Política de Privacidad Vigente');
      expect(result.sections).toHaveLength(1);
      expect(result.sections[0].heading).toBe('1. Datos Personales');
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
