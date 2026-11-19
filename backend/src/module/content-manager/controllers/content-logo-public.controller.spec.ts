import { Test, TestingModule } from '@nestjs/testing';
import { ContentLogoPublicController } from './content-logo-public.controller';
import { ContentLogoService } from '../services/content-logo.service';
import { ContentLogoConfig } from '../entities/content-logo-config.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';

describe('ContentLogoPublicController (*.spec.ts)', () => {
  let controller: ContentLogoPublicController;
  let service: jest.Mocked<Partial<ContentLogoService>>;

  const mockAsset: ContentMediaAsset = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    publicUrl: 'https://cdn.enterprise.com/content/logo/logo-brand.svg',
    storageKey: 'sensitive/internal/path/logo-brand.svg',
    storageDriver: 's3',
    originalName: 'logo-brand.svg',
    mimeType: 'image/svg+xml',
    extension: 'svg',
    sizeBytes: 45000,
    checksumSha256: 'secret-checksum-123456',
    widthPx: null,
    heightPx: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  const mockLogo: ContentLogoConfig = {
    id: '550e8400-e29b-41d4-a716-446655440001',
    singletonKey: 1,
    imageAssetId: mockAsset.id,
    imageAsset: mockAsset,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    service = {
      getLogoConfig: jest.fn().mockResolvedValue(mockLogo),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentLogoPublicController],
      providers: [{ provide: ContentLogoService, useValue: service }],
    }).compile();

    controller = module.get<ContentLogoPublicController>(
      ContentLogoPublicController,
    );
  });

  describe('Seguridad Pública', () => {
    it('no debe tener guardias de autenticación a nivel de controlador', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        ContentLogoPublicController,
      );
      expect(guards).toBeUndefined();
    });
  });

  describe('GET / (getPublicLogo)', () => {
    it('debe retornar los metadatos públicos del logo sanitizados dentro del envelope', async () => {
      const result = await controller.getPublicLogo();

      expect(service.getLogoConfig).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      expect(result.data.publicUrl).toBe(mockAsset.publicUrl);
      expect(result.data.mimeType).toBe('image/svg+xml');
      expect(result.data.extension).toBe('svg');

      expect((result.data as any).storageKey).toBeUndefined();
      expect((result.data as any).checksumSha256).toBeUndefined();
      expect((result.data as any).storageDriver).toBeUndefined();
      expect((result.data as any).id).toBeUndefined();
      expect((result.data as any).singletonKey).toBeUndefined();
    });
  });
});
