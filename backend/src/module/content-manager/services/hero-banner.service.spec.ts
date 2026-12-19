import { Test, TestingModule } from '@nestjs/testing';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { HeroBannerService } from './hero-banner.service';
import { ContentHeroBannerRepository } from '../repositories/content-hero-banner.repository';
import { AuditService } from './audit.service';
import { ContentHeroBanner } from '../entities/content-hero-banner.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { ReorderHeroBannersDto } from '../dto/reorder-hero-banners.dto';
import { CurrentUserContext } from '../interfaces/user-context.interface';

describe('HeroBannerService (*.spec.ts)', () => {
  let service: HeroBannerService;
  let repository: jest.Mocked<Partial<ContentHeroBannerRepository>>;
  let auditService: jest.Mocked<Partial<AuditService>>;
  let mockQueryRunner: any;
  let mockQueryBuilder: any;

  const mockUserContext: CurrentUserContext = {
    userId: 'admin-uuid-1',
    email: 'admin@enterprise.com',
    ipAddress: '127.0.0.1',
    roles: ['ADMIN'],
  };

  const createMockAsset = (id: string): ContentMediaAsset =>
    ({
      id,
      publicUrl: `https://cdn.enterprise.com/assets/${id}.webp`,
      url: `https://cdn.enterprise.com/assets/${id}.webp`,
      originalName: `Asset ${id}`,
      altText: `Asset ${id}`,
      widthPx: 1920,
      heightPx: 600,
      width: 1920,
      height: 600,
      mimeType: 'image/webp',
      fileSize: 102400,
      storageDriver: 's3',
      storageKey: `private/keys/${id}.webp`,
      checksumSha256: 'a1b2c3d4e5f67890abcdef1234567890',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    }) as unknown as ContentMediaAsset;

  const createMockBanner = (
    id: string,
    position: number,
    isActive = true,
  ): ContentHeroBanner =>
    ({
      id,
      position,
      isActive,
      link: `/promociones/${position}`,
      imageAssetId: `asset-${position}`,
      imageAsset: createMockAsset(`asset-${position}`),
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    }) as ContentHeroBanner;

  beforeEach(async () => {
    mockQueryBuilder = {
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
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
      },
    };

    repository = {
      runInTransaction: jest.fn().mockImplementation(async (operation) => {
        return operation(mockQueryRunner);
      }),
      findActiveBannersForUpdate: jest.fn(),
      updatePositionsAtomic: jest.fn().mockResolvedValue(undefined),
      findAllAdmin: jest.fn(),
      findActivePublic: jest.fn(),
      softDelete: jest.fn().mockResolvedValue(undefined),
    };

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HeroBannerService,
        { provide: ContentHeroBannerRepository, useValue: repository },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<HeroBannerService>(HeroBannerService);
  });

  describe('1. deleteHeroBanner (Eliminación y Compactación)', () => {
    const validId1 = '550e8400-e29b-41d4-a716-446655440001';
    const validId2 = '550e8400-e29b-41d4-a716-446655440002';
    const validId3 = '550e8400-e29b-41d4-a716-446655440003';

    it('debe rechazar con BadRequestException si el ID no es un UUID válido', async () => {
      await expect(
        service.deleteHeroBanner('invalid-uuid-format', mockUserContext),
      ).rejects.toThrow(BadRequestException);

      expect(repository.runInTransaction).not.toHaveBeenCalled();
    });

    it('debe lanzar NotFoundException si el banner no existe o ya tiene soft delete', async () => {
      const activeBanners = [
        createMockBanner(validId1, 1),
        createMockBanner(validId2, 2),
      ];
      repository.findActiveBannersForUpdate!.mockResolvedValue(activeBanners);

      const nonExistentId = '550e8400-e29b-41d4-a716-446655449999';

      await expect(
        service.deleteHeroBanner(nonExistentId, mockUserContext),
      ).rejects.toThrow(NotFoundException);

      expect(mockQueryRunner.manager.update).not.toHaveBeenCalled();
      expect(repository.updatePositionsAtomic).not.toHaveBeenCalled();
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('debe lanzar ConflictException (409) con mensaje "No se puede eliminar el último banner" si solo queda 1 banner vigente', async () => {
      const singleBanner = [createMockBanner(validId1, 1)];
      repository.findActiveBannersForUpdate!.mockResolvedValue(singleBanner);

      await expect(
        service.deleteHeroBanner(validId1, mockUserContext),
      ).rejects.toThrow(ConflictException);

      await expect(
        service.deleteHeroBanner(validId1, mockUserContext),
      ).rejects.toThrow(/No se puede eliminar el último banner/i);

      expect(mockQueryRunner.manager.update).not.toHaveBeenCalled();
      expect(repository.updatePositionsAtomic).not.toHaveBeenCalled();
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('debe compactar exitosamente: al tener 3 banners (1, 2, 3) y borrar la posición 2, la posición 3 pasa a 2', async () => {
      const b1 = createMockBanner(validId1, 1);
      const b2 = createMockBanner(validId2, 2);
      const b3 = createMockBanner(validId3, 3);

      repository.findActiveBannersForUpdate!.mockResolvedValue([b1, b2, b3]);

      const result = await service.deleteHeroBanner(validId2, mockUserContext);

      expect(result.success).toBe(true);

      expect(mockQueryRunner.manager.update).toHaveBeenCalledWith(
        ContentHeroBanner,
        { id: validId2 },
        { deletedAt: expect.any(Date) },
      );

      expect(repository.updatePositionsAtomic).toHaveBeenCalledWith(
        [
          expect.objectContaining({ id: validId1, position: 1 }),
          expect.objectContaining({ id: validId3, position: 2 }),
        ],
        mockQueryRunner,
      );

      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'DELETE_HERO_BANNER',
          resource: 'content_hero_banner',
          resourceId: validId2,
          userContext: mockUserContext,
          previousState: expect.objectContaining({
            deletedBannerId: validId2,
            deletedPosition: 2,
          }),
          newState: expect.objectContaining({
            remainingCount: 2,
            newOrder: [
              { id: validId1, position: 1 },
              { id: validId3, position: 2 },
            ],
          }),
        }),
      );
    });
  });

  describe('2. reorderHeroBanners (Reordenamiento en Dos Fases)', () => {
    const id1 = '550e8400-e29b-41d4-a716-446655440001';
    const id2 = '550e8400-e29b-41d4-a716-446655440002';
    const id3 = '550e8400-e29b-41d4-a716-446655440003';

    it('debe rechazar con ConflictException (409) si el payload no incluye todos los banners vigentes actuales', async () => {
      const activeBanners = [
        createMockBanner(id1, 1),
        createMockBanner(id2, 2),
        createMockBanner(id3, 3),
      ];
      repository.findActiveBannersForUpdate!.mockResolvedValue(activeBanners);

      const incompleteDto: ReorderHeroBannersDto = {
        items: [
          { id: id1, position: 1 },
          { id: id2, position: 2 },
        ],
      };

      await expect(
        service.reorderHeroBanners(incompleteDto, mockUserContext),
      ).rejects.toThrow(ConflictException);

      expect(mockQueryBuilder.execute).not.toHaveBeenCalled();
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('debe rechazar con BadRequestException (400) si viene un ID ajeno o que ya fue eliminado', async () => {
      const activeBanners = [
        createMockBanner(id1, 1),
        createMockBanner(id2, 2),
      ];
      repository.findActiveBannersForUpdate!.mockResolvedValue(activeBanners);

      const foreignId = '550e8400-e29b-41d4-a716-446655449999';
      const invalidDto: ReorderHeroBannersDto = {
        items: [
          { id: id1, position: 1 },
          { id: foreignId, position: 2 },
        ],
      };

      await expect(
        service.reorderHeroBanners(invalidDto, mockUserContext),
      ).rejects.toThrow(BadRequestException);

      expect(mockQueryBuilder.execute).not.toHaveBeenCalled();
    });

    it('debe ejecutar la estrategia en dos fases (Two-Phase Update) para no violar el índice UNIQUE parcial', async () => {
      const b1 = createMockBanner(id1, 1);
      const b2 = createMockBanner(id2, 2);
      repository.findActiveBannersForUpdate!.mockResolvedValue([b1, b2]);

      const swapDto: ReorderHeroBannersDto = {
        items: [
          { id: id1, position: 2 },
          { id: id2, position: 1 },
        ],
      };

      const updatedB1 = { ...b1, position: 2 };
      const updatedB2 = { ...b2, position: 1 };
      repository.findAllAdmin!.mockResolvedValue([updatedB2, updatedB1]);

      const result = await service.reorderHeroBanners(swapDto, mockUserContext);

      expect(repository.runInTransaction).toHaveBeenCalledWith(
        expect.any(Function),
        'SERIALIZABLE',
      );

      expect(mockQueryBuilder.execute).toHaveBeenCalledTimes(4);

      expect(mockQueryBuilder.set).toHaveBeenCalledWith({
        deletedAt: expect.any(Function),
      });

      expect(mockQueryBuilder.set).toHaveBeenCalledWith({
        position: 2,
        deletedAt: null,
      });
      expect(mockQueryBuilder.set).toHaveBeenCalledWith({
        position: 1,
        deletedAt: null,
      });

      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'REORDER_HERO_BANNERS',
          resource: 'content_hero_banner',
          userContext: mockUserContext,
          previousState: {
            positions: [
              { id: id1, position: 1 },
              { id: id2, position: 2 },
            ],
          },
          newState: {
            positions: [
              { id: id1, position: 2 },
              { id: id2, position: 1 },
            ],
          },
        }),
      );

      expect(result).toHaveLength(2);
      expect(result[0].id).toBe(id2);
      expect(result[0].position).toBe(1);
      expect(result[1].id).toBe(id1);
      expect(result[1].position).toBe(2);
    });
  });

  describe('3. findPublicHeroBanners (Consulta Pública)', () => {
    it('debe retornar únicamente banners activos (is_active = true) y no eliminados, ordenados por position ASC', async () => {
      const publicBanners = [
        createMockBanner('550e8400-e29b-41d4-a716-446655440001', 1, true),
        createMockBanner('550e8400-e29b-41d4-a716-446655440002', 2, true),
      ];
      repository.findActivePublic!.mockResolvedValue(publicBanners);

      const result = await service.findPublicHeroBanners();

      expect(repository.findActivePublic).toHaveBeenCalledTimes(1);
      expect(result).toHaveLength(2);
      expect(result[0].position).toBe(1);
      expect(result[1].position).toBe(2);
    });

    it('no debe exponer campos sensibles (storageKey, hashes internos, timestamps admin)', async () => {
      const bannerWithSensitiveAsset = createMockBanner(
        '550e8400-e29b-41d4-a716-446655440001',
        1,
        true,
      );
      repository.findActivePublic!.mockResolvedValue([
        bannerWithSensitiveAsset,
      ]);

      const result = await service.findPublicHeroBanners();

      expect(result).toHaveLength(1);
      const publicBanner = result[0];

      expect(publicBanner.id).toBeDefined();
      expect(publicBanner.link).toBeDefined();
      expect(publicBanner.position).toBe(1);
      expect(publicBanner.image).toBeDefined();
      expect(publicBanner.image!.publicUrl).toBe(
        bannerWithSensitiveAsset.imageAsset.publicUrl,
      );

      expect((publicBanner as any).deletedAt).toBeUndefined();
      expect((publicBanner as any).imageAssetId).toBeUndefined();
      expect((publicBanner as any).isActive).toBeUndefined();
      expect((publicBanner.image as any).storageKey).toBeUndefined();
      expect((publicBanner.image as any).checksumSha256).toBeUndefined();
      expect((publicBanner.image as any).storageDriver).toBeUndefined();
    });

    it('debe reflejar inmediatamente cambios tras publicación o desactivación sin caché obsoleta', async () => {
      const banner1 = createMockBanner('banner-1', 1, true);
      const banner2 = createMockBanner('banner-2', 2, true);

      repository
        .findActivePublic!.mockResolvedValueOnce([banner1, banner2])
        .mockResolvedValueOnce([banner1]);

      const firstCall = await service.findPublicHeroBanners();
      expect(firstCall).toHaveLength(2);

      const secondCall = await service.findPublicHeroBanners();
      expect(secondCall).toHaveLength(1);
      expect(secondCall[0].id).toBe('banner-1');
      expect(repository.findActivePublic).toHaveBeenCalledTimes(2);
    });

    it('debe incluir desktopImageUrl y hacer fallback en mobileImageUrl cuando mobileImageAsset es null', async () => {
      const bannerWithoutMobile = createMockBanner('banner-no-mob', 1, true);
      (bannerWithoutMobile as any).mobileImageAsset = null;
      repository.findActivePublic!.mockResolvedValue([bannerWithoutMobile]);

      const result = await service.findPublicHeroBanners();

      expect(result).toHaveLength(1);
      expect(result[0].desktopImageUrl).toBe(
        bannerWithoutMobile.imageAsset.publicUrl,
      );
      expect(result[0].mobileImageUrl).toBe(
        bannerWithoutMobile.imageAsset.publicUrl,
      );
    });
  });
});
