import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { HeroBannerAdminService } from './hero-banner-admin.service';
import { ContentHeroBannerRepository } from '../repositories/content-hero-banner.repository';
import { MediaProcessingService } from './media-processing.service';
import { AssetReferenceCheckerService } from './asset-reference-checker.service';
import { AuditService } from './audit.service';
import { MEDIA_STORAGE_PORT } from '../constants/content-manager.constants';
import { ContentHeroBanner } from '../entities/content-hero-banner.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';

describe('HeroBannerAdminService (*.spec.ts)', () => {
  let service: HeroBannerAdminService;
  let heroBannerRepository: jest.Mocked<Partial<ContentHeroBannerRepository>>;
  let mediaProcessingService: jest.Mocked<Partial<MediaProcessingService>>;
  let storagePort: { upload: jest.Mock; delete: jest.Mock };
  let referenceChecker: jest.Mocked<Partial<AssetReferenceCheckerService>>;
  let auditService: jest.Mocked<Partial<AuditService>>;

  const mockUserContext = {
    userId: 'user-uuid-1',
    email: 'admin@enterprise.com',
    ipAddress: '192.168.1.100',
  };

  const validBannerId = '550e8400-e29b-41d4-a716-446655440001';
  const validAssetId = '550e8400-e29b-41d4-a716-446655440000';

  const mockFile = {
    buffer: Buffer.from('fake-image-bytes'),
    mimetype: 'image/png',
    originalname: 'hero-summer.png',
    size: 1024 * 500,
  } as Express.Multer.File;

  const mockProcessed = {
    storageKey: 'content/hero-banners/test-uuid.png',
    originalName: 'hero-summer.png',
    mimeType: 'image/png',
    extension: 'png',
    sizeBytes: 1024 * 500,
    checksumSha256: 'abcdef1234567890',
    widthPx: 1920,
    heightPx: 1080,
    buffer: mockFile.buffer,
  };

  beforeEach(async () => {
    heroBannerRepository = {
      findAllAdmin: jest.fn(),
      findActiveBannersForUpdate: jest.fn(),
      findById: jest.fn(),
      save: jest.fn(),
      updatePositionsAtomic: jest.fn().mockResolvedValue(undefined),
      softDelete: jest.fn().mockResolvedValue(undefined),
      runInTransaction: jest.fn().mockImplementation((work) =>
        work({
          manager: {
            create: jest.fn((entity, val) => ({ ...val })),
            save: jest.fn((entity, val) =>
              Promise.resolve({
                id: val.id || validBannerId,
                createdAt: new Date(),
                updatedAt: new Date(),
                ...val,
              }),
            ),
            findOne: jest.fn(),
          },
        }),
      ),
      findByAssetId: jest.fn().mockResolvedValue([]),
    };

    mediaProcessingService = {
      process: jest.fn().mockResolvedValue(mockProcessed),
    };

    storagePort = {
      upload: jest.fn().mockResolvedValue({
        publicUrl: 'https://cdn.example.com/content/hero-banners/test-uuid.png',
      }),
      delete: jest.fn().mockResolvedValue(undefined),
    };

    referenceChecker = {
      registerReferenceProvider: jest.fn(),
      canDeleteAsset: jest.fn().mockResolvedValue(true),
      deleteAsset: jest
        .fn()
        .mockResolvedValue({ success: true, id: 'test', message: 'ok' }),
    };

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HeroBannerAdminService,
        {
          provide: ContentHeroBannerRepository,
          useValue: heroBannerRepository,
        },
        { provide: MediaProcessingService, useValue: mediaProcessingService },
        { provide: MEDIA_STORAGE_PORT, useValue: storagePort },
        { provide: AssetReferenceCheckerService, useValue: referenceChecker },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<HeroBannerAdminService>(HeroBannerAdminService);
    service.onModuleInit();
  });

  describe('create', () => {
    it('debe lanzar BadRequestException (400) si falta el archivo de imagen', async () => {
      await expect(
        service.create({} as any, null as any, mockUserContext),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe lanzar ConflictException (409) si ya existen 3 banners activos', async () => {
      heroBannerRepository.findActiveBannersForUpdate = jest
        .fn()
        .mockResolvedValue([
          { id: '1', position: 1 },
          { id: '2', position: 2 },
          { id: '3', position: 3 },
        ] as ContentHeroBanner[]);

      await expect(
        service.create({} as any, mockFile, mockUserContext),
      ).rejects.toThrow(ConflictException);

      expect(storagePort.delete).toHaveBeenCalledWith(mockProcessed.storageKey);
    });

    it('debe crear exitosamente un banner, asignando posición al final si no se envía', async () => {
      heroBannerRepository.findActiveBannersForUpdate = jest
        .fn()
        .mockResolvedValue([{ id: '1', position: 1 }] as ContentHeroBanner[]);

      const result = await service.create(
        { link: '/promociones' },
        mockFile,
        mockUserContext,
      );

      expect(result).toBeDefined();
      expect(result.position).toBe(2);
      expect(result.link).toBe('/promociones');
      expect(storagePort.upload).toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'CREATE_HERO_BANNER',
          resource: 'content_hero_banner',
        }),
      );
    });

    it('debe desplazar banners existentes si se solicita posición ocupada (ej. pos 1)', async () => {
      heroBannerRepository.findActiveBannersForUpdate = jest
        .fn()
        .mockResolvedValue([
          { id: '1', position: 1 },
          { id: '2', position: 2 },
        ] as ContentHeroBanner[]);

      const result = await service.create(
        { position: 1 },
        mockFile,
        mockUserContext,
      );

      expect(result.position).toBe(1);
      expect(heroBannerRepository.updatePositionsAtomic).toHaveBeenCalled();
    });
    it('debe ejecutar compensación en el storage si la transacción en base de datos arroja un error', async () => {
      heroBannerRepository.findActiveBannersForUpdate = jest
        .fn()
        .mockResolvedValue([]);

      heroBannerRepository.runInTransaction = jest
        .fn()
        .mockRejectedValue(new Error('DB connection dropped during insert'));

      await expect(
        service.create({ link: '/test' }, mockFile, mockUserContext),
      ).rejects.toThrow('DB connection dropped during insert');

      expect(storagePort.delete).toHaveBeenCalledWith(mockProcessed.storageKey);
    });
  });

  describe('update', () => {
    it('debe lanzar BadRequestException si el ID no es UUID', async () => {
      await expect(
        service.update('invalid-uuid', {}, undefined, mockUserContext),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe lanzar NotFoundException si el banner no existe o tiene soft delete', async () => {
      heroBannerRepository.findActiveBannersForUpdate = jest
        .fn()
        .mockResolvedValue([]);

      await expect(
        service.update(validBannerId, {}, undefined, mockUserContext),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe reemplazar imagen en update(): persistir nuevo asset y verificar referencias antes de limpiar asset previo', async () => {
      const oldAssetId = 'old-asset-uuid-1111';
      const existing = {
        id: validBannerId,
        imageAssetId: oldAssetId,
        link: '/old-link',
        position: 1,
        isActive: true,
      } as ContentHeroBanner;

      heroBannerRepository.findActiveBannersForUpdate = jest
        .fn()
        .mockResolvedValue([existing]);

      referenceChecker.canDeleteAsset = jest.fn().mockResolvedValue(true);

      const result = await service.update(
        validBannerId,
        { link: '/updated-link' },
        mockFile,
        mockUserContext,
      );

      expect(result).toBeDefined();
      expect(storagePort.upload).toHaveBeenCalled();
      expect(referenceChecker.canDeleteAsset).toHaveBeenCalledWith(oldAssetId);
      expect(referenceChecker.deleteAsset).toHaveBeenCalledWith(oldAssetId);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'UPDATE_HERO_BANNER',
        }),
      );
    });

    it('debe actualizar link e isActive sin cambiar la posición si no se provee', async () => {
      const existing = {
        id: validBannerId,
        imageAssetId: validAssetId,
        link: '/old-link',
        position: 1,
        isActive: true,
      } as ContentHeroBanner;

      heroBannerRepository.findActiveBannersForUpdate = jest
        .fn()
        .mockResolvedValue([existing]);

      const result = await service.update(
        validBannerId,
        { link: '/new-link', isActive: false },
        undefined,
        mockUserContext,
      );

      expect(result.link).toBe('/new-link');
      expect(result.isActive).toBe(false);
      expect(result.position).toBe(1);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'UPDATE_HERO_BANNER',
        }),
      );
    });

    it('debe reordenar banners si se provee una nueva posición', async () => {
      const bannerA = { id: validBannerId, position: 1 } as ContentHeroBanner;
      const bannerB = { id: 'other-id', position: 2 } as ContentHeroBanner;

      heroBannerRepository.findActiveBannersForUpdate = jest
        .fn()
        .mockResolvedValue([bannerA, bannerB]);

      const result = await service.update(
        validBannerId,
        { position: 2 },
        undefined,
        mockUserContext,
      );

      expect(result.position).toBe(2);
      expect(heroBannerRepository.updatePositionsAtomic).toHaveBeenCalled();
    });
  });

  describe('findAllAdmin', () => {
    it('debe retornar lista de banners ordenados con imágenes mapeadas', async () => {
      heroBannerRepository.findAllAdmin = jest.fn().mockResolvedValue([
        {
          id: validBannerId,
          imageAssetId: validAssetId,
          link: '/promo-1',
          position: 1,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          imageAsset: {
            id: validAssetId,
            publicUrl: 'https://cdn.example.com/banner.png',
            widthPx: 1920,
            heightPx: 1080,
            originalName: 'banner.png',
            mimeType: 'image/png',
          } as ContentMediaAsset,
        } as ContentHeroBanner,
      ]);

      const results = await service.findAllAdmin();

      expect(results).toHaveLength(1);
      expect(results[0].id).toBe(validBannerId);
      expect(results[0].image?.publicUrl).toBe(
        'https://cdn.example.com/banner.png',
      );
    });
  });
});
