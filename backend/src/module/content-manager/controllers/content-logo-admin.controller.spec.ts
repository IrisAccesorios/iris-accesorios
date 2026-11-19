import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ContentLogoAdminController } from './content-logo-admin.controller';
import { ContentLogoService } from '../services/content-logo.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import {
  CONTENT_READ,
  CONTENT_WRITE,
} from '../constants/content-manager.constants';
import { ContentLogoConfig } from '../entities/content-logo-config.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';

describe('ContentLogoAdminController (*.spec.ts)', () => {
  let controller: ContentLogoAdminController;
  let service: jest.Mocked<Partial<ContentLogoService>>;
  let reflector: Reflector;

  const mockAsset: ContentMediaAsset = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    publicUrl: 'https://cdn.enterprise.com/content/logo/logo-dark.png',
    storageKey: 'content/logo/logo-dark.png',
    storageDriver: 's3',
    originalName: 'logo-dark.png',
    mimeType: 'image/png',
    extension: 'png',
    sizeBytes: 154000,
    checksumSha256: 'abc123sha256',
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
    originalname: 'logo-new.png',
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
      controllers: [ContentLogoAdminController],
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

    controller = module.get<ContentLogoAdminController>(
      ContentLogoAdminController,
    );
    reflector = module.get<Reflector>(Reflector);
  });

  describe('Seguridad y Permisos RBAC', () => {
    it('debe tener aplicados los guardias JwtAuthGuard y PermissionsGuard', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        ContentLogoAdminController,
      );
      expect(guards).toBeDefined();
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(PermissionsGuard);
    });

    it('getLogo() debe exigir permiso CONTENT_READ', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.getLogo,
      );
      expect(permissions).toContain(CONTENT_READ);
    });

    it('replaceLogo() debe exigir permiso CONTENT_WRITE', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.replaceLogo,
      );
      expect(permissions).toContain(CONTENT_WRITE);
    });
  });

  describe('Endpoints del Controlador', () => {
    it('getLogo() debe retornar configuración del logo en envelope estándar', async () => {
      const result = await controller.getLogo();

      expect(service.getLogoConfig).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      expect(result.data.id).toBe(mockLogo.id);
      expect(result.data.singletonKey).toBe(1);
      expect(result.data.image?.publicUrl).toBe(mockAsset.publicUrl);
      expect(result.timestamp).toBeDefined();
    });

    it('replaceLogo() debe invocar service.replaceLogo con archivo y userContext', async () => {
      const result = await controller.replaceLogo(mockFile, mockUserReq);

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
      expect(result.data.image?.mimeType).toBe('image/png');
    });
  });
});
