import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { ContentLogoService } from './content-logo.service';
import { ContentLogoConfig } from '../entities/content-logo-config.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { MediaProcessingService } from './media-processing.service';
import { AssetReferenceCheckerService } from './asset-reference-checker.service';
import { AuditService } from './audit.service';
import { MEDIA_STORAGE_PORT } from '../constants/content-manager.constants';
import type { MediaStoragePort } from '../interfaces/media-storage.port';
import { CurrentUserContext } from '../interfaces/user-context.interface';
import { ProcessedMediaFile } from '../interfaces/upload-options.interface';

describe('ContentLogoService (*.spec.ts)', () => {
  let service: ContentLogoService;
  let logoRepository: jest.Mocked<Partial<Repository<ContentLogoConfig>>>;
  let dataSource: jest.Mocked<Partial<DataSource>>;
  let mediaProcessingService: jest.Mocked<Partial<MediaProcessingService>>;
  let storagePort: jest.Mocked<MediaStoragePort>;
  let referenceChecker: jest.Mocked<Partial<AssetReferenceCheckerService>>;
  let auditService: jest.Mocked<Partial<AuditService>>;
  let mockQueryRunner: any;
  let mockQueryBuilder: any;

  const mockUserContext: CurrentUserContext = {
    userId: 'admin-uuid-1',
    email: 'admin@enterprise.com',
    ipAddress: '127.0.0.1',
    roles: ['ADMIN'],
  };

  const createMockAsset = (id: string, ext = 'png'): ContentMediaAsset =>
    ({
      id,
      publicUrl: `https://cdn.enterprise.com/content/logo/${id}.${ext}`,
      storageKey: `content/logo/${id}.${ext}`,
      storageDriver: 's3',
      originalName: `logo.${ext}`,
      mimeType: ext === 'svg' ? 'image/svg+xml' : 'image/png',
      extension: ext,
      sizeBytes: 50000,
      checksumSha256: 'checksum-hash-123',
      widthPx: 300,
      heightPx: 80,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    }) as ContentMediaAsset;

  const createMockLogo = (
    id: string,
    asset: ContentMediaAsset,
  ): ContentLogoConfig =>
    ({
      id,
      singletonKey: 1,
      imageAssetId: asset.id,
      imageAsset: asset,
      createdAt: new Date(),
      updatedAt: new Date(),
    }) as ContentLogoConfig;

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
        create: jest.fn((entityClass, data) => ({ ...data, id: 'new-id' })),
        save: jest.fn((entityClass, data) =>
          Promise.resolve({ ...data, id: data.id || 'saved-id' }),
        ),
        createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
      },
    };

    dataSource = {
      createQueryRunner: jest.fn().mockReturnValue(mockQueryRunner),
    };

    logoRepository = {
      findOne: jest.fn(),
    };

    mediaProcessingService = {
      process: jest.fn(),
    };

    storagePort = {
      upload: jest.fn().mockResolvedValue({
        publicUrl: 'https://cdn.enterprise.com/content/logo/uploaded.png',
      }),
      delete: jest.fn().mockResolvedValue(undefined),
      exists: jest.fn().mockResolvedValue(true),
    };

    referenceChecker = {
      registerReferenceProvider: jest.fn(),
      canDeleteAsset: jest.fn().mockResolvedValue(true),
      deleteAsset: jest.fn().mockResolvedValue({
        success: true,
        id: 'old-asset-id',
        message: 'Deleted',
      }),
    };

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContentLogoService,
        {
          provide: getRepositoryToken(ContentLogoConfig),
          useValue: logoRepository,
        },
        { provide: DataSource, useValue: dataSource },
        { provide: MediaProcessingService, useValue: mediaProcessingService },
        { provide: MEDIA_STORAGE_PORT, useValue: storagePort },
        { provide: AssetReferenceCheckerService, useValue: referenceChecker },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<ContentLogoService>(ContentLogoService);
  });

  describe('1. getLogoConfig()', () => {
    it('debe lanzar NotFoundException (404) si no existe registro singleton en base de datos', async () => {
      logoRepository.findOne!.mockResolvedValue(null);

      await expect(service.getLogoConfig()).rejects.toThrow(NotFoundException);
      await expect(service.getLogoConfig()).rejects.toThrow(
        /Logo no configurado/i,
      );

      expect(logoRepository.findOne).toHaveBeenCalledWith({
        where: { placement: 'store_header' },
        relations: { imageAsset: true },
      });
    });

    it('debe retornar la configuración del logo cuando existe', async () => {
      const asset = createMockAsset('asset-1');
      const logo = createMockLogo('logo-1', asset);
      logoRepository.findOne!.mockResolvedValue(logo);

      const result = await service.getLogoConfig();

      expect(result).toBeDefined();
      expect(result.id).toBe('logo-1');
      expect(result.singletonKey).toBe(1);
      expect(result.imageAsset.publicUrl).toBe(asset.publicUrl);
    });
  });

  describe('2. replaceLogo() - Validaciones y Rechazos', () => {
    it('debe rechazar con BadRequestException si no se adjunta archivo', async () => {
      await expect(
        service.replaceLogo(null as any, mockUserContext),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.replaceLogo(
          { buffer: Buffer.alloc(0) } as any,
          mockUserContext,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(mediaProcessingService.process).not.toHaveBeenCalled();
      expect(storagePort.upload).not.toHaveBeenCalled();
    });

    it('debe rechazar con BadRequestException si el archivo supera 1 MB', async () => {
      const oversizedFile = {
        buffer: Buffer.alloc(1024 * 1024 + 1),
        mimetype: 'image/png',
        originalname: 'large-logo.png',
      } as Express.Multer.File;

      await expect(
        service.replaceLogo(oversizedFile, mockUserContext),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.replaceLogo(oversizedFile, mockUserContext),
      ).rejects.toThrow(/excede el tamaño máximo permitido de 1 MB/i);

      expect(mediaProcessingService.process).not.toHaveBeenCalled();
    });

    it('debe rechazar con BadRequestException si el formato es distinto a PNG o SVG', async () => {
      const invalidMimeFile = {
        buffer: Buffer.from('fake-jpeg-bytes'),
        mimetype: 'image/jpeg',
        originalname: 'logo.jpg',
      } as Express.Multer.File;

      mediaProcessingService.process!.mockRejectedValue(
        new BadRequestException(
          "El tipo de archivo 'image/jpeg' no está permitido. Formatos aceptados: image/png, image/svg+xml",
        ),
      );

      await expect(
        service.replaceLogo(invalidMimeFile, mockUserContext),
      ).rejects.toThrow(BadRequestException);

      expect(storagePort.upload).not.toHaveBeenCalled();
    });

    it('debe rechazar con BadRequestException si el SVG contiene etiquetas <script> o payloads XSS', async () => {
      const maliciousSvgFile = {
        buffer: Buffer.from('<svg><script>alert("xss")</script></svg>'),
        mimetype: 'image/svg+xml',
        originalname: 'malicious.svg',
      } as Express.Multer.File;

      mediaProcessingService.process!.mockRejectedValue(
        new BadRequestException(
          'El archivo SVG contiene etiquetas <script> no permitidas por seguridad.',
        ),
      );

      await expect(
        service.replaceLogo(maliciousSvgFile, mockUserContext),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.replaceLogo(maliciousSvgFile, mockUserContext),
      ).rejects.toThrow(/etiquetas <script> no permitidas/i);

      expect(storagePort.upload).not.toHaveBeenCalled();
    });
  });

  describe('3. replaceLogo() - Flujo Transaccional y Persistencia', () => {
    const validFile = {
      buffer: Buffer.from('valid-png-bytes'),
      mimetype: 'image/png',
      originalname: 'logo.png',
    } as Express.Multer.File;

    const mockProcessed: ProcessedMediaFile = {
      storageKey: 'content/logo/uuid-new.png',
      originalName: 'logo.png',
      mimeType: 'image/png',
      extension: 'png',
      sizeBytes: 25000,
      checksumSha256: 'sha-new',
      widthPx: 300,
      heightPx: 80,
      buffer: validFile.buffer,
    };

    it('debe ejecutar flujo exitoso: persistir nuevo asset, aplicar bloqueo pesimista y actualizar imageAssetId', async () => {
      mediaProcessingService.process!.mockResolvedValue(mockProcessed);
      storagePort.upload.mockResolvedValue({
        publicUrl: 'https://cdn.enterprise.com/content/logo/uuid-new.png',
      });

      const oldAsset = createMockAsset('old-asset-uuid');
      const existingLogo = createMockLogo('logo-singleton-id', oldAsset);
      mockQueryBuilder.getOne.mockResolvedValue(existingLogo);

      const result = await service.replaceLogo(validFile, mockUserContext);

      expect(storagePort.upload).toHaveBeenCalledWith(
        validFile.buffer,
        mockProcessed.storageKey,
        mockProcessed.mimeType,
      );

      expect(mockQueryRunner.startTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.manager.create).toHaveBeenCalledWith(
        ContentMediaAsset,
        expect.objectContaining({
          storageKey: mockProcessed.storageKey,
          mimeType: 'image/png',
        }),
      );

      expect(mockQueryBuilder.setLock).toHaveBeenCalledWith(
        'pessimistic_write',
      );
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'logo.placement = :placement',
        { placement: 'store_header' },
      );

      expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();

      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'REPLACE_LOGO',
          resource: 'content_logo_config',
          userContext: mockUserContext,
          previousState: {
            previousAssetId: 'old-asset-uuid',
          },
        }),
      );

      expect(result).toBeDefined();
    });

    it('debe soportar bootstrap inicial: crear la fila singleton si no existe registro previo', async () => {
      mediaProcessingService.process!.mockResolvedValue(mockProcessed);
      mockQueryBuilder.getOne.mockResolvedValue(null);

      const result = await service.replaceLogo(validFile, mockUserContext);

      expect(mockQueryRunner.manager.create).toHaveBeenCalledWith(
        ContentLogoConfig,
        expect.objectContaining({
          singletonKey: 1,
        }),
      );
      expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
      expect(result).toBeDefined();
    });
  });

  describe('4. replaceLogo() - Rollback y Compensación en Storage', () => {
    const validFile = {
      buffer: Buffer.from('valid-png-bytes'),
      mimetype: 'image/png',
      originalname: 'logo.png',
    } as Express.Multer.File;

    const mockProcessed: ProcessedMediaFile = {
      storageKey: 'content/logo/uuid-fail.png',
      originalName: 'logo.png',
      mimeType: 'image/png',
      extension: 'png',
      sizeBytes: 25000,
      checksumSha256: 'sha-fail',
      widthPx: 300,
      heightPx: 80,
      buffer: validFile.buffer,
    };

    it('si queryRunner.manager.save() falla, debe ejecutar rollback e invocar storagePort.delete() exactamente 1 vez', async () => {
      mediaProcessingService.process!.mockResolvedValue(mockProcessed);
      storagePort.upload.mockResolvedValue({
        publicUrl: 'https://cdn.enterprise.com/content/logo/uuid-fail.png',
      });

      const dbError = new Error('Database connection lost / disk full');
      mockQueryRunner.manager.save.mockRejectedValueOnce(dbError);

      await expect(
        service.replaceLogo(validFile, mockUserContext),
      ).rejects.toThrow('Database connection lost / disk full');

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(mockQueryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalledTimes(1);

      expect(storagePort.delete).toHaveBeenCalledTimes(1);
      expect(storagePort.delete).toHaveBeenCalledWith(mockProcessed.storageKey);

      expect(auditService.log).not.toHaveBeenCalled();
    });
  });

  describe('5. replaceLogo() - Verificación y Limpieza de Referencias del Asset Anterior', () => {
    const validFile = {
      buffer: Buffer.from('valid-png-bytes'),
      mimetype: 'image/png',
      originalname: 'logo.png',
    } as Express.Multer.File;

    const mockProcessed: ProcessedMediaFile = {
      storageKey: 'content/logo/uuid-clean.png',
      originalName: 'logo.png',
      mimeType: 'image/png',
      extension: 'png',
      sizeBytes: 25000,
      checksumSha256: 'sha-clean',
      widthPx: 300,
      heightPx: 80,
      buffer: validFile.buffer,
    };

    it('debe limpiar el asset anterior si canDeleteAsset() retorna true', async () => {
      mediaProcessingService.process!.mockResolvedValue(mockProcessed);
      const oldAsset = createMockAsset('old-asset-to-delete');
      const existingLogo = createMockLogo('logo-1', oldAsset);
      mockQueryBuilder.getOne.mockResolvedValue(existingLogo);
      referenceChecker.canDeleteAsset!.mockResolvedValue(true);

      await service.replaceLogo(validFile, mockUserContext);

      expect(referenceChecker.canDeleteAsset).toHaveBeenCalledWith(
        'old-asset-to-delete',
      );
      expect(referenceChecker.deleteAsset).toHaveBeenCalledWith(
        'old-asset-to-delete',
      );
    });

    it('no debe limpiar el asset anterior si canDeleteAsset() retorna false (está en uso en otra sección)', async () => {
      mediaProcessingService.process!.mockResolvedValue(mockProcessed);
      const oldAsset = createMockAsset('old-asset-in-use');
      const existingLogo = createMockLogo('logo-1', oldAsset);
      mockQueryBuilder.getOne.mockResolvedValue(existingLogo);
      referenceChecker.canDeleteAsset!.mockResolvedValue(false);

      await service.replaceLogo(validFile, mockUserContext);

      expect(referenceChecker.canDeleteAsset).toHaveBeenCalledWith(
        'old-asset-in-use',
      );
      expect(referenceChecker.deleteAsset).not.toHaveBeenCalled();
    });
  });
});
