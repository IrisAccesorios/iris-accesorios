import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { AdminContentController } from './admin-content.controller';
import { ContentMediaService } from '../services/content-media.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import {
  CONTENT_READ,
  CONTENT_WRITE,
  CONTENT_DELETE,
  CONTENT_PUBLISH,
} from '../constants/content-manager.constants';
import { MediaAssetQueryDto } from '../dto/media-asset-query.dto';
import { PublishContentDto } from '../dto/publish-content.dto';

describe('AdminContentController (*.spec.ts)', () => {
  let controller: AdminContentController;
  let service: jest.Mocked<Partial<ContentMediaService>>;
  let reflector: Reflector;

  beforeEach(async () => {
    service = {
      uploadAsset: jest.fn().mockResolvedValue({
        id: '11111111-1111-4111-8111-111111111111',
        url: 'http://localhost:3000/uploads/test.png',
      } as any),
      findAll: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
      } as any),
      findById: jest.fn().mockResolvedValue({
        id: '22222222-2222-4222-8222-222222222222',
        url: 'http://localhost:3000/uploads/item.png',
      } as any),
      deleteAsset: jest.fn().mockResolvedValue({
        success: true,
      } as any),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminContentController],
      providers: [
        { provide: ContentMediaService, useValue: service },
        Reflector,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<AdminContentController>(AdminContentController);
    reflector = module.get<Reflector>(Reflector);
  });

  describe('Integración de Guardias de Seguridad RBAC', () => {
    it('debe tener aplicados JwtAuthGuard y PermissionsGuard a nivel de controlador', () => {
      const guards = Reflect.getMetadata('__guards__', AdminContentController);
      expect(guards).toBeDefined();
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(PermissionsGuard);
    });

    it('uploadFile() debe requerir permiso CONTENT_WRITE', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.uploadFile,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain(CONTENT_WRITE);
    });

    it('findAll() debe requerir permiso CONTENT_READ', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.findAll,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain(CONTENT_READ);
    });

    it('findOne() debe requerir permiso CONTENT_READ', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.findOne,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain(CONTENT_READ);
    });

    it('remove() debe requerir permiso CONTENT_DELETE', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.remove,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain(CONTENT_DELETE);
    });

    it('publishContent() debe requerir permiso CONTENT_PUBLISH', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.publishContent,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain(CONTENT_PUBLISH);
    });
  });

  describe('Operaciones del Controlador', () => {
    it('uploadFile() delega correctamente al servicio', async () => {
      const mockFile = { originalname: 'banner.png' } as Express.Multer.File;
      const result = await controller.uploadFile(mockFile);

      expect(service.uploadAsset).toHaveBeenCalledWith(mockFile);
      expect(result).toHaveProperty('id');
    });

    it('findAll() delega correctamente los filtros al servicio', async () => {
      const query: MediaAssetQueryDto = { page: 1, limit: 10 };
      const result = await controller.findAll(query);

      expect(service.findAll).toHaveBeenCalledWith(query);
      expect(result).toHaveProperty('items');
    });

    it('findOne() delega el ID al servicio', async () => {
      const uuid = '22222222-2222-4222-8222-222222222222';
      const result = await controller.findOne(uuid);

      expect(service.findById).toHaveBeenCalledWith(uuid);
      expect(result).toHaveProperty('id', uuid);
    });

    it('remove() delega el borrado al servicio', async () => {
      const uuid = '33333333-3333-4333-8333-333333333333';
      const result = await controller.remove(uuid);

      expect(service.deleteAsset).toHaveBeenCalledWith(uuid);
      expect(result).toEqual({ success: true });
    });

    it('publishContent() retorna confirmación de publicación', async () => {
      const dto: PublishContentDto = {
        targetId: '44444444-4444-4444-8444-444444444444',
        channel: 'storefront_production',
      };
      const result = await controller.publishContent(dto);

      expect(result.success).toBe(true);
      expect(result.targetId).toBe(dto.targetId);
      expect(result.channel).toBe('storefront_production');
      expect(result.publishedAt).toBeDefined();
    });
  });
});
