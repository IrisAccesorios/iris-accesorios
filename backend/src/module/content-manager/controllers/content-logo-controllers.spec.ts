import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ContentLogoAdminController } from './content-logo-admin.controller';
import { ContentLogoPublicController } from './content-logo-public.controller';
import { ContentLogoService } from '../services/content-logo.service';
import { ContentLogoConfig } from '../entities/content-logo-config.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';

describe('ContentLogoControllers (*.spec.ts)', () => {
  let adminController: ContentLogoAdminController;
  let publicController: ContentLogoPublicController;
  let service: jest.Mocked<Partial<ContentLogoService>>;

  const mockAsset: ContentMediaAsset = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    publicUrl: 'https://cdn.enterprise.com/content/logo/logo-brand.png',
    storageKey: 'internal/private/logo-brand.png',
    storageDriver: 's3',
    originalName: 'logo-brand.png',
    mimeType: 'image/png',
    extension: 'png',
    sizeBytes: 154000,
    checksumSha256: 'secret-checksum-hash',
    widthPx: 300,
    heightPx: 80,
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

  const mockFile = {
    buffer: Buffer.from('fake-png-bytes'),
    mimetype: 'image/png',
    originalname: 'logo-brand.png',
    size: 154000,
  } as Express.Multer.File;

  const mockUserReq = {
    user: { id: 'admin-1', email: 'admin@enterprise.com', roles: ['ADMIN'] },
    ip: '127.0.0.1',
    headers: { 'user-agent': 'Jest-Agent' },
  };

  beforeEach(async () => {
    service = {
      getLogoConfig: jest.fn().mockResolvedValue(mockLogo),
      replaceLogo: jest.fn().mockResolvedValue(mockLogo),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentLogoAdminController, ContentLogoPublicController],
      providers: [
        { provide: ContentLogoService, useValue: service },
        Reflector,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    adminController = module.get<ContentLogoAdminController>(
      ContentLogoAdminController,
    );
    publicController = module.get<ContentLogoPublicController>(
      ContentLogoPublicController,
    );
  });

  describe('ContentLogoAdminController', () => {
    it('replaceLogo() debe procesar correctamente el archivo multipart y userContext', async () => {
      const result = await adminController.replaceLogo(mockFile, mockUserReq);

      expect(service.replaceLogo).toHaveBeenCalledTimes(1);
      expect(service.replaceLogo).toHaveBeenCalledWith(
        mockFile,
        expect.objectContaining({
          userId: 'admin-1',
          email: 'admin@enterprise.com',
          ipAddress: '127.0.0.1',
        }),
      );

      expect(result.success).toBe(true);
      expect(result.data.id).toBe(mockLogo.id);
      expect(result.data.image?.publicUrl).toBe(mockAsset.publicUrl);
    });
  });

  describe('ContentLogoPublicController', () => {
    it('getPublicLogo() debe filtrar y nunca exponer storageKey ni metadatos internos', async () => {
      const result = await publicController.getPublicLogo();

      expect(service.getLogoConfig).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);

      expect(result.data.publicUrl).toBe(mockAsset.publicUrl);
      expect(result.data.widthPx).toBe(300);
      expect(result.data.heightPx).toBe(80);
      expect(result.data.mimeType).toBe('image/png');
      expect(result.data.extension).toBe('png');

      expect((result.data as any).storageKey).toBeUndefined();
      expect((result.data as any).checksumSha256).toBeUndefined();
      expect((result.data as any).storageDriver).toBeUndefined();
      expect((result.data as any).id).toBeUndefined();
      expect((result.data as any).singletonKey).toBeUndefined();
      expect((result.data as any).imageAssetId).toBeUndefined();
      expect((result.data as any).createdAt).toBeUndefined();
      expect((result.data as any).updatedAt).toBeUndefined();
    });
  });
});
