import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConflictException } from '@nestjs/common';
import { ContentMediaService } from './content-media.service';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { MEDIA_STORAGE_PORT } from '../constants/content-manager.constants';
import { MediaStoragePort } from '../interfaces/media-storage.port';
import { MediaProcessingService } from './media-processing.service';
import { AssetReferenceCheckerService } from './asset-reference-checker.service';
import { ProcessedMediaFile } from '../interfaces/upload-options.interface';

describe('ContentMediaService', () => {
  let service: ContentMediaService;
  let repository: jest.Mocked<Repository<ContentMediaAsset>>;
  let storagePort: jest.Mocked<MediaStoragePort>;
  let processingService: jest.Mocked<MediaProcessingService>;
  let referenceChecker: jest.Mocked<AssetReferenceCheckerService>;

  const mockFile: Express.Multer.File = {
    fieldname: 'file',
    originalname: 'hero-banner.png',
    encoding: '7bit',
    mimetype: 'image/png',
    size: 1024,
    buffer: Buffer.from('test-image-data'),
    destination: '',
    filename: '',
    path: '',
    stream: null as any,
  };

  const mockProcessed: ProcessedMediaFile = {
    storageKey: 'content/assets/mock-uuid-1234.png',
    originalName: 'hero-banner.png',
    mimeType: 'image/png',
    extension: 'png',
    sizeBytes: 1024,
    checksumSha256: 'a1b2c3d4e5f6',
    widthPx: 1920,
    heightPx: 1080,
    buffer: mockFile.buffer,
  };

  const mockSavedAsset: ContentMediaAsset = {
    id: 'asset-uuid-5678',
    storageKey: mockProcessed.storageKey,
    originalName: mockProcessed.originalName,
    mimeType: mockProcessed.mimeType,
    extension: mockProcessed.extension,
    sizeBytes: mockProcessed.sizeBytes,
    widthPx: mockProcessed.widthPx,
    heightPx: mockProcessed.heightPx,
    publicUrl:
      'http://localhost:3000/uploads/content/assets/mock-uuid-1234.png',
    checksumSha256: mockProcessed.checksumSha256,
    createdAt: new Date(),
    deletedAt: null,
  };

  beforeEach(async () => {
    const mockRepo = {
      create: jest.fn(),
      save: jest.fn(),
      findOne: jest.fn(),
      softDelete: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    const mockStorage: MediaStoragePort = {
      upload: jest.fn(),
      delete: jest.fn(),
      exists: jest.fn(),
    };

    const mockProcessing = {
      process: jest.fn(),
    };

    const mockReferenceChecker = {
      canDeleteAsset: jest.fn(),
      deleteAsset: jest.fn(),
      getActiveReferences: jest.fn(),
      registerReferenceProvider: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContentMediaService,
        {
          provide: getRepositoryToken(ContentMediaAsset),
          useValue: mockRepo,
        },
        {
          provide: MEDIA_STORAGE_PORT,
          useValue: mockStorage,
        },
        {
          provide: MediaProcessingService,
          useValue: mockProcessing,
        },
        {
          provide: AssetReferenceCheckerService,
          useValue: mockReferenceChecker,
        },
      ],
    }).compile();

    service = module.get<ContentMediaService>(ContentMediaService);
    repository = module.get(getRepositoryToken(ContentMediaAsset));
    storagePort = module.get(MEDIA_STORAGE_PORT);
    processingService = module.get(MediaProcessingService);
    referenceChecker = module.get(AssetReferenceCheckerService);
  });

  describe('Flujo Exitoso de Subida', () => {
    it('debe orquestar validación -> upload a storage -> persistencia en base de datos', async () => {
      processingService.process.mockResolvedValue(mockProcessed);
      storagePort.upload.mockResolvedValue({
        publicUrl: mockSavedAsset.publicUrl,
      });
      repository.create.mockReturnValue(mockSavedAsset);
      repository.save.mockResolvedValue(mockSavedAsset);

      const result = await service.uploadAsset(mockFile);

      expect(processingService.process).toHaveBeenCalledTimes(1);
      expect(processingService.process).toHaveBeenCalledWith(
        mockFile,
        undefined,
      );

      expect(storagePort.upload).toHaveBeenCalledTimes(1);
      expect(storagePort.upload).toHaveBeenCalledWith(
        mockProcessed.buffer,
        mockProcessed.storageKey,
        mockProcessed.mimeType,
      );

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          storageKey: mockProcessed.storageKey,
          originalName: mockProcessed.originalName,
          publicUrl: mockSavedAsset.publicUrl,
          checksumSha256: mockProcessed.checksumSha256,
        }),
      );
      expect(repository.save).toHaveBeenCalledTimes(1);
      expect(result).toEqual(mockSavedAsset);
      expect(storagePort.delete).not.toHaveBeenCalled();
    });
  });

  describe('Estrategia de Compensación (Rollback)', () => {
    it('debe ejecutar storagePort.delete exactamente una vez y relanzar el error si repository.save falla', async () => {
      const dbError = new Error(
        'Database connection timeout or constraint error',
      );

      processingService.process.mockResolvedValue(mockProcessed);
      storagePort.upload.mockResolvedValue({
        publicUrl: mockSavedAsset.publicUrl,
      });
      storagePort.delete.mockResolvedValue();
      repository.create.mockReturnValue(mockSavedAsset);
      repository.save.mockRejectedValue(dbError);

      await expect(service.uploadAsset(mockFile)).rejects.toThrow(
        'Database connection timeout or constraint error',
      );

      expect(storagePort.delete).toHaveBeenCalledTimes(1);
      expect(storagePort.delete).toHaveBeenCalledWith(mockProcessed.storageKey);
    });

    it('debe manejar errores en la propia compensación sin silenciar la excepción de BD original', async () => {
      const dbError = new Error('Primary Key Collision');
      const storageError = new Error('Storage service unreachable');

      processingService.process.mockResolvedValue(mockProcessed);
      storagePort.upload.mockResolvedValue({
        publicUrl: mockSavedAsset.publicUrl,
      });
      repository.create.mockReturnValue(mockSavedAsset);
      repository.save.mockRejectedValue(dbError);
      storagePort.delete.mockRejectedValue(storageError);

      await expect(service.uploadAsset(mockFile)).rejects.toThrow(
        'Primary Key Collision',
      );
      expect(storagePort.delete).toHaveBeenCalledTimes(1);
    });
  });

  describe('Integridad Referencial y Borrado Seguro', () => {
    it('debe rechazar la eliminación si AssetReferenceCheckerService reporta referencias activas', async () => {
      const assetId = 'asset-linked-hero-id';
      referenceChecker.deleteAsset.mockRejectedValue(
        new ConflictException(
          'No se puede eliminar el asset multimedia porque está vinculado activamente a las secciones: [Hero].',
        ),
      );

      await expect(service.deleteAsset(assetId)).rejects.toThrow(
        ConflictException,
      );
      await expect(service.deleteAsset(assetId)).rejects.toThrow(
        /vinculado activamente a las secciones/i,
      );
      expect(referenceChecker.deleteAsset).toHaveBeenCalledWith(assetId);
    });

    it('debe permitir la eliminación si no existen referencias activas', async () => {
      const assetId = 'asset-free-id';
      const expectedResponse = {
        success: true,
        id: assetId,
        message: 'Asset multimedia eliminado correctamente.',
      };

      referenceChecker.deleteAsset.mockResolvedValue(expectedResponse);

      const response = await service.deleteAsset(assetId);

      expect(referenceChecker.deleteAsset).toHaveBeenCalledWith(assetId);
      expect(response).toEqual(expectedResponse);
    });
  });
});
