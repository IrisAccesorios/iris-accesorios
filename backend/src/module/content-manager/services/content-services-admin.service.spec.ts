import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import {
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { ContentServicesAdminService } from './content-services-admin.service';
import { ContentService } from '../entities/content-service.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { ContentServiceStatus } from '../enums/content-service-status.enum';
import { MediaProcessingService } from './media-processing.service';
import { AssetReferenceCheckerService } from './asset-reference-checker.service';
import { AuditService } from './audit.service';
import { MEDIA_STORAGE_PORT } from '../constants/content-manager.constants';
import type { MediaStoragePort } from '../interfaces/media-storage.port';
import { CurrentUserContext } from '../interfaces/user-context.interface';
import { ProcessedMediaFile } from '../interfaces/upload-options.interface';

describe('ContentServicesAdminService (*.spec.ts)', () => {
  let service: ContentServicesAdminService;
  let dataSource: jest.Mocked<Partial<DataSource>>;
  let mediaProcessingService: jest.Mocked<Partial<MediaProcessingService>>;
  let storagePort: jest.Mocked<MediaStoragePort>;
  let referenceChecker: jest.Mocked<Partial<AssetReferenceCheckerService>>;
  let auditService: jest.Mocked<Partial<AuditService>>;

  let mockQueryRunner: any;
  let mockSelectQueryBuilder: any;
  let mockUpdateQueryBuilder: any;

  const mockUserContext: CurrentUserContext = {
    userId: 'admin-uuid-123',
    email: 'admin@enterprise.com',
    ipAddress: '127.0.0.1',
    roles: ['ADMIN'],
  };

  const createMockService = (
    id: string,
    position: number,
    status = ContentServiceStatus.DRAFT,
    imageAssetId: string | null = null,
  ): ContentService =>
    ({
      id,
      title: `Servicio ${position}`,
      description: `Descripción del servicio ${position}`,
      position,
      status,
      imageAssetId,
      imageAsset: imageAssetId
        ? ({
            id: imageAssetId,
            publicUrl: `https://cdn.example.com/assets/${imageAssetId}.png`,
            widthPx: 600,
            heightPx: 800,
            originalName: 'service.png',
          } as ContentMediaAsset)
        : null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    }) as ContentService;

  beforeEach(async () => {
    mockSelectQueryBuilder = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };

    mockUpdateQueryBuilder = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    mockQueryRunner = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      manager: {
        create: jest.fn((entityClass, data) => ({
          ...data,
          id: data.id || 'generated-uuid-new',
        })),
        save: jest.fn((entityClass, data) =>
          Promise.resolve({
            ...data,
            id: data.id || 'saved-uuid',
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
        ),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        findOne: jest.fn(),
        createQueryBuilder: jest.fn((entityClass?: any) => {
          if (entityClass) {
            return mockSelectQueryBuilder;
          }
          return mockUpdateQueryBuilder;
        }),
      },
    };

    dataSource = {
      createQueryRunner: jest.fn().mockReturnValue(mockQueryRunner),
      getRepository: jest.fn().mockReturnValue({
        find: jest.fn(),
        findOne: jest.fn(),
      }),
    };

    mediaProcessingService = {
      process: jest.fn(),
    };

    storagePort = {
      upload: jest.fn(),
      delete: jest.fn().mockResolvedValue(undefined),
    };

    referenceChecker = {
      registerReferenceProvider: jest.fn(),
      canDeleteAsset: jest.fn().mockResolvedValue(true),
      deleteAsset: jest.fn().mockResolvedValue(undefined),
    };

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContentServicesAdminService,
        { provide: DataSource, useValue: dataSource },
        { provide: MediaProcessingService, useValue: mediaProcessingService },
        { provide: MEDIA_STORAGE_PORT, useValue: storagePort },
        { provide: AssetReferenceCheckerService, useValue: referenceChecker },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<ContentServicesAdminService>(
      ContentServicesAdminService,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('findAllAdmin()', () => {
    it('debe consultar y retornar todos los servicios vigentes ordenados por position ASC', async () => {
      const mockServices = [
        createMockService('srv-1', 1, ContentServiceStatus.PUBLISHED, 'asset-1'),
        createMockService('srv-2', 2, ContentServiceStatus.DRAFT, null),
      ];

      (dataSource.getRepository as jest.Mock)().find.mockResolvedValue(
        mockServices,
      );

      const result = await service.findAllAdmin();

      expect(result).toHaveLength(2);
      expect(result[0].id).toBe('srv-1');
      expect(result[0].position).toBe(1);
      expect(result[0].image?.id).toBe('asset-1');
      expect(result[1].id).toBe('srv-2');
      expect(result[1].image).toBeNull();
    });
  });

  describe('create()', () => {
    it('Caso 1: debe crear exitosamente un servicio en estado DRAFT sin archivo adjunto', async () => {
      mockSelectQueryBuilder.getMany.mockResolvedValue([]);

      const dto = {
        title: 'Consultoría en la Nube',
        description: 'Servicio de arquitectura y migración cloud.',
        status: ContentServiceStatus.DRAFT,
      };

      const result = await service.create(dto, undefined, mockUserContext);

      expect(mediaProcessingService.process).not.toHaveBeenCalled();
      expect(storagePort.upload).not.toHaveBeenCalled();

      expect(mockQueryRunner.manager.create).toHaveBeenCalledWith(
        ContentService,
        expect.objectContaining({
          title: dto.title,
          description: dto.description,
          position: 1,
          status: ContentServiceStatus.DRAFT,
          imageAssetId: null,
        }),
      );

      expect(mockQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(mockQueryRunner.rollbackTransaction).not.toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalledTimes(1);

      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'CREATE_SERVICE',
          resource: 'content_service',
          userContext: mockUserContext,
        }),
      );

      expect(result.title).toBe(dto.title);
      expect(result.position).toBe(1);
      expect(result.image).toBeNull();
    });

    it('Caso 2: debe lanzar ConflictException (409) si ya existen 6 servicios vigentes', async () => {
      const existingSix = [
        createMockService('1', 1),
        createMockService('2', 2),
        createMockService('3', 3),
        createMockService('4', 4),
        createMockService('5', 5),
        createMockService('6', 6),
      ];
      mockSelectQueryBuilder.getMany.mockResolvedValue(existingSix);

      const dto = {
        title: 'Servicio Número Siete',
        description: 'Excede el límite máximo.',
        status: ContentServiceStatus.DRAFT,
      };

      await expect(
        service.create(dto, undefined, mockUserContext),
      ).rejects.toThrow(ConflictException);

      await expect(
        service.create(dto, undefined, mockUserContext),
      ).rejects.toThrow('Límite máximo de 6 servicios alcanzado.');

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });

    it('Caso 3: debe desplazar hacia adelante los servicios en conflicto cuando se inserta en posición ocupada', async () => {
      const activeServices = [
        createMockService('srv-1', 1),
        createMockService('srv-2', 2),
        createMockService('srv-3', 3),
      ];
      mockSelectQueryBuilder.getMany.mockResolvedValue(activeServices);

      const dto = {
        title: 'Servicio en Posición 2',
        description: 'Debe desplazar a srv-2 y srv-3.',
        position: 2,
        status: ContentServiceStatus.DRAFT,
      };

      const result = await service.create(dto, undefined, mockUserContext);

      expect(mockUpdateQueryBuilder.update).toHaveBeenCalledWith(ContentService);
      expect(mockUpdateQueryBuilder.execute).toHaveBeenCalled();

      expect(mockQueryRunner.manager.create).toHaveBeenCalledWith(
        ContentService,
        expect.objectContaining({
          title: dto.title,
          position: 2,
        }),
      );

      expect(mockQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(result.position).toBe(2);
    });

    it('debe rechazar con BadRequestException si se intenta crear en estado PUBLISHED sin imagen', async () => {
      const dto = {
        title: 'Publicado Sin Imagen',
        description: 'Debe fallar',
        status: ContentServiceStatus.PUBLISHED,
      };

      await expect(
        service.create(dto, undefined, mockUserContext),
      ).rejects.toThrow(
        'Un servicio solo puede publicarse si cuenta con título, descripción e imagen',
      );

      expect(dataSource.createQueryRunner).not.toHaveBeenCalled();
    });
  });

  describe('update()', () => {
    it('Caso 4: debe ejecutar compensación (storagePort.delete) si el guardado en BD falla durante update con nueva imagen', async () => {
      const existingService = createMockService(
        '550e8400-e29b-41d4-a716-446655440001',
        1,
        ContentServiceStatus.PUBLISHED,
        'old-asset-uuid',
      );
      mockSelectQueryBuilder.getMany.mockResolvedValue([existingService]);

      const mockFile: Express.Multer.File = {
        buffer: Buffer.from('fake-new-image'),
        originalname: 'replacement.png',
        mimetype: 'image/png',
        size: 50000,
      } as Express.Multer.File;

      const processedMedia: ProcessedMediaFile = {
        buffer: Buffer.from('processed-image'),
        storageKey: 'content/services/replacement-uuid.png',
        mimeType: 'image/png',
        extension: 'png',
        sizeBytes: 50000,
        checksumSha256: 'sha-256-mock',
        originalName: 'replacement.png',
        widthPx: 600,
        heightPx: 800,
      };

      (mediaProcessingService.process as jest.Mock).mockResolvedValue(
        processedMedia,
      );
      (storagePort.upload as jest.Mock).mockResolvedValue({
        publicUrl: 'https://cdn.example.com/content/services/replacement-uuid.png',
      });

      mockQueryRunner.manager.save.mockRejectedValueOnce(
        new Error('Database deadlock / connection lost'),
      );

      const dto = {
        title: 'Título Actualizado',
      };

      await expect(
        service.update(
          '550e8400-e29b-41d4-a716-446655440001',
          dto,
          mockFile,
          mockUserContext,
        ),
      ).rejects.toThrow('Database deadlock / connection lost');

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(mockQueryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalledTimes(1);

      expect(storagePort.delete).toHaveBeenCalledWith(
        'content/services/replacement-uuid.png',
      );
    });

    it('debe lanzar NotFoundException si el servicio a actualizar no existe', async () => {
      mockSelectQueryBuilder.getMany.mockResolvedValue([]);

      await expect(
        service.update(
          '550e8400-e29b-41d4-a716-446655440099',
          { title: 'No Existe' },
          undefined,
          mockUserContext,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
    });

    it('debe rechazar con BadRequestException si se envía removeImage === true y un archivo simultáneamente', async () => {
      const mockFile: Express.Multer.File = {
        buffer: Buffer.from('image-data'),
        originalname: 'test.png',
        mimetype: 'image/png',
      } as Express.Multer.File;

      await expect(
        service.update(
          '550e8400-e29b-41d4-a716-446655440001',
          { removeImage: true },
          mockFile,
          mockUserContext,
        ),
      ).rejects.toThrow(
        'No se puede enviar un archivo de imagen y solicitar su remoción al mismo tiempo',
      );
    });

    it('debe rechazar con BadRequestException si se transiciona a PUBLISHED y se remueve la imagen', async () => {
      const existingService = createMockService(
        '550e8400-e29b-41d4-a716-446655440001',
        1,
        ContentServiceStatus.DRAFT,
        'old-asset-uuid',
      );
      mockSelectQueryBuilder.getMany.mockResolvedValue([existingService]);

      await expect(
        service.update(
          '550e8400-e29b-41d4-a716-446655440001',
          { status: ContentServiceStatus.PUBLISHED, removeImage: true },
          undefined,
          mockUserContext,
        ),
      ).rejects.toThrow(
        'Un servicio solo puede publicarse si cuenta con título, descripción e imagen',
      );
    });

    it('Test 1: debe rechazar con BadRequestException al intentar transicionar un servicio a PUBLISHED sin contar con imageAssetId', async () => {
      const draftWithoutImage = createMockService(
        '550e8400-e29b-41d4-a716-446655440001',
        1,
        ContentServiceStatus.DRAFT,
        null,
      );
      mockSelectQueryBuilder.getMany.mockResolvedValue([draftWithoutImage]);

      await expect(
        service.update(
          '550e8400-e29b-41d4-a716-446655440001',
          { status: ContentServiceStatus.PUBLISHED },
          undefined,
          mockUserContext,
        ),
      ).rejects.toThrow(
        'Un servicio solo puede publicarse si cuenta con título, descripción e imagen',
      );
    });

    it('Test 2: validación exitosa de publicación cuando el servicio cuenta con título, descripción e imagen', async () => {
      const draftWithImage = createMockService(
        '550e8400-e29b-41d4-a716-446655440001',
        1,
        ContentServiceStatus.DRAFT,
        'valid-asset-uuid',
      );
      mockSelectQueryBuilder.getMany.mockResolvedValue([draftWithImage]);

      const result = await service.update(
        '550e8400-e29b-41d4-a716-446655440001',
        { status: ContentServiceStatus.PUBLISHED },
        undefined,
        mockUserContext,
      );

      expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(
        ContentService,
        expect.objectContaining({
          status: ContentServiceStatus.PUBLISHED,
        }),
      );
      expect(result.status).toBe(ContentServiceStatus.PUBLISHED);
    });

    it('Subtarea 4: debe cambiar automáticamente status a DRAFT si se retira la imagen de un servicio PUBLISHED', async () => {
      const existingService = createMockService(
        '550e8400-e29b-41d4-a716-446655440001',
        1,
        ContentServiceStatus.PUBLISHED,
        'old-asset-uuid',
      );
      mockSelectQueryBuilder.getMany.mockResolvedValue([existingService]);

      const result = await service.update(
        '550e8400-e29b-41d4-a716-446655440001',
        { removeImage: true },
        undefined,
        mockUserContext,
      );

      expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(
        ContentService,
        expect.objectContaining({
          status: ContentServiceStatus.DRAFT,
          imageAssetId: null,
        }),
      );
      expect(result.status).toBe(ContentServiceStatus.DRAFT);
      expect(result.image).toBeNull();
    });

    it('debe ejecutar reordenamiento seguro si se solicita cambio de posición', async () => {
      const srv1 = createMockService(
        '550e8400-e29b-41d4-a716-446655440001',
        1,
      );
      const srv2 = createMockService(
        '550e8400-e29b-41d4-a716-446655440002',
        2,
      );
      const srv3 = createMockService(
        '550e8400-e29b-41d4-a716-446655440003',
        3,
      );
      mockSelectQueryBuilder.getMany.mockResolvedValue([srv1, srv2, srv3]);

      const result = await service.update(
        '550e8400-e29b-41d4-a716-446655440001',
        { position: 3 },
        undefined,
        mockUserContext,
      );

      expect(mockUpdateQueryBuilder.update).toHaveBeenCalledWith(ContentService);
      expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
      expect(result.position).toBe(3);
    });
  });

  describe('delete()', () => {
    it('Caso 5: debe ejecutar soft delete y compactar las posiciones de los registros restantes a 1..N', async () => {
      const srv1 = createMockService(
        '550e8400-e29b-41d4-a716-446655440001',
        1,
        ContentServiceStatus.PUBLISHED,
        'asset-1',
      );
      const srv2 = createMockService(
        '550e8400-e29b-41d4-a716-446655440002',
        2,
        ContentServiceStatus.DRAFT,
        null,
      );
      const srv3 = createMockService(
        '550e8400-e29b-41d4-a716-446655440003',
        3,
        ContentServiceStatus.PUBLISHED,
        'asset-3',
      );

      mockSelectQueryBuilder.getMany.mockResolvedValue([srv1, srv2, srv3]);

      const result = await service.delete(
        '550e8400-e29b-41d4-a716-446655440002',
        mockUserContext,
      );

      expect(mockQueryRunner.manager.update).toHaveBeenCalledWith(
        ContentService,
        { id: '550e8400-e29b-41d4-a716-446655440002' },
        { deletedAt: expect.any(Date) },
      );

      expect(mockUpdateQueryBuilder.update).toHaveBeenCalledWith(ContentService);

      expect(mockQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(mockQueryRunner.release).toHaveBeenCalledTimes(1);

      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'DELETE_SERVICE',
          resource: 'content_service',
          resourceId: '550e8400-e29b-41d4-a716-446655440002',
        }),
      );

      expect(result.success).toBe(true);
      expect(result.message).toContain('eliminado correctamente');
    });

    it('debe lanzar NotFoundException si el servicio a eliminar no existe', async () => {
      mockSelectQueryBuilder.getMany.mockResolvedValue([]);

      await expect(
        service.delete(
          '550e8400-e29b-41d4-a716-446655440099',
          mockUserContext,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
    });
  });

  describe('reorderServices()', () => {
    const id1 = '550e8400-e29b-41d4-a716-446655440001';
    const id2 = '550e8400-e29b-41d4-a716-446655440002';
    const id3 = '550e8400-e29b-41d4-a716-446655440003';

    it('debe rechazar con ConflictException (409) si el lote no incluye todos los servicios vigentes', async () => {
      const activeServices = [
        createMockService(id1, 1),
        createMockService(id2, 2),
        createMockService(id3, 3),
      ];
      mockSelectQueryBuilder.getMany.mockResolvedValue(activeServices);

      const incompleteDto = {
        items: [
          { id: id1, position: 1 },
          { id: id2, position: 2 },
        ],
      };

      await expect(
        service.reorderServices(incompleteDto, mockUserContext),
      ).rejects.toThrow(ConflictException);

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('debe rechazar con ConflictException (409) si se envía un ID inexistente en los vigentes', async () => {
      const activeServices = [
        createMockService(id1, 1),
        createMockService(id2, 2),
      ];
      mockSelectQueryBuilder.getMany.mockResolvedValue(activeServices);

      const invalidDto = {
        items: [
          { id: id1, position: 1 },
          { id: '550e8400-e29b-41d4-a716-446655449999', position: 2 },
        ],
      };

      await expect(
        service.reorderServices(invalidDto, mockUserContext),
      ).rejects.toThrow(ConflictException);

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
    });

    it('debe ejecutar actualización en dos fases con aislamiento SERIALIZABLE', async () => {
      const srv1 = createMockService(id1, 1);
      const srv2 = createMockService(id2, 2);
      mockSelectQueryBuilder.getMany.mockResolvedValue([srv1, srv2]);

      const swapDto = {
        items: [
          { id: id1, position: 2 },
          { id: id2, position: 1 },
        ],
      };

      (dataSource.getRepository as jest.Mock)().find.mockResolvedValue([
        { ...srv2, position: 1 },
        { ...srv1, position: 2 },
      ]);

      const result = await service.reorderServices(swapDto, mockUserContext);

      expect(mockQueryRunner.startTransaction).toHaveBeenCalledWith(
        'SERIALIZABLE',
      );

      expect(mockUpdateQueryBuilder.set).toHaveBeenCalledWith({
        deletedAt: expect.any(Function),
      });

      expect(mockUpdateQueryBuilder.set).toHaveBeenCalledWith({
        position: expect.any(Number),
        deletedAt: null,
      });

      expect(mockQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'REORDER_SERVICES',
          resource: 'content_service',
          userContext: mockUserContext,
        }),
      );

      expect(result).toHaveLength(2);
    });
  });

  describe('findPublicServices()', () => {
    it('debe consultar exclusivamente servicios PUBLISHED y no eliminados', async () => {
      const publishedService = createMockService(
        '550e8400-e29b-41d4-a716-446655440001',
        1,
        ContentServiceStatus.PUBLISHED,
        'asset-pub-1',
      );

      (dataSource.getRepository as jest.Mock)().find.mockResolvedValue([
        publishedService,
      ]);

      const result = await service.findPublicServices();

      expect((dataSource.getRepository as jest.Mock)().find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: ContentServiceStatus.PUBLISHED,
          }),
          relations: { imageAsset: true },
          order: { position: 'ASC' },
        }),
      );

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('550e8400-e29b-41d4-a716-446655440001');
      expect(result[0].image?.publicUrl).toBe(
        'https://cdn.example.com/assets/asset-pub-1.png',
      );
      expect((result[0] as any).status).toBeUndefined();
      expect((result[0] as any).deletedAt).toBeUndefined();
    });
  });
});
