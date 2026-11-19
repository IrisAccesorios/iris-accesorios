import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { HeroBannerAdminController } from './hero-banner-admin.controller';
import { HeroBannerAdminService } from '../services/hero-banner-admin.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import {
  CONTENT_READ,
  CONTENT_WRITE,
  CONTENT_DELETE,
} from '../constants/content-manager.constants';
import { CreateHeroBannerDto } from '../dto/create-hero-banner.dto';
import { UpdateHeroBannerDto } from '../dto/update-hero-banner.dto';

import { HeroBannerService } from '../services/hero-banner.service';

describe('HeroBannerAdminController (*.spec.ts)', () => {
  let controller: HeroBannerAdminController;
  let service: jest.Mocked<Partial<HeroBannerAdminService>>;
  let heroBannerServiceMock: jest.Mocked<Partial<HeroBannerService>>;
  let reflector: Reflector;

  const validId = '550e8400-e29b-41d4-a716-446655440001';
  const mockFile = {
    buffer: Buffer.from('fake-image-bytes'),
    mimetype: 'image/png',
    originalname: 'hero.png',
  } as Express.Multer.File;

  const mockUserReq = {
    user: { id: 'admin-id-1', email: 'admin@enterprise.com', roles: ['ADMIN'] },
    ip: '127.0.0.1',
    headers: { 'user-agent': 'Jest-Test-Agent' },
  };

  const mockResponseDto = {
    id: validId,
    imageAssetId: '550e8400-e29b-41d4-a716-446655440000',
    link: '/promociones',
    position: 1,
    isActive: true,
    createdAt: '2026-09-23T18:00:00.000Z',
    updatedAt: '2026-09-23T18:00:00.000Z',
    image: null,
  };

  beforeEach(async () => {
    service = {
      create: jest.fn().mockResolvedValue(mockResponseDto),
      update: jest.fn().mockResolvedValue(mockResponseDto),
      findAllAdmin: jest.fn().mockResolvedValue([mockResponseDto]),
      findById: jest.fn().mockResolvedValue(mockResponseDto),
      delete: jest.fn().mockResolvedValue({
        success: true,
        message: 'Hero banner eliminado exitosamente.',
      }),
    };

    heroBannerServiceMock = {
      deleteHeroBanner: jest.fn().mockResolvedValue({
        success: true,
        message: 'Hero banner eliminado exitosamente.',
      }),
      reorderHeroBanners: jest.fn().mockResolvedValue([mockResponseDto as any]),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HeroBannerAdminController],
      providers: [
        { provide: HeroBannerAdminService, useValue: service },
        { provide: HeroBannerService, useValue: heroBannerServiceMock },
        Reflector,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<HeroBannerAdminController>(
      HeroBannerAdminController,
    );
    reflector = module.get<Reflector>(Reflector);
  });

  describe('Metadatos de Seguridad y Permisos RBAC', () => {
    it('debe tener aplicados los guardias JwtAuthGuard y PermissionsGuard en el controlador', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        HeroBannerAdminController,
      );
      expect(guards).toBeDefined();
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(PermissionsGuard);
    });

    it('create() debe exigir permiso CONTENT_WRITE', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.create,
      );
      expect(permissions).toContain(CONTENT_WRITE);
    });

    it('findAll() y findOne() deben exigir permiso CONTENT_READ', () => {
      const readAllPerms = reflector.get<string[]>(
        'permissions',
        controller.findAll,
      );
      const readOnePerms = reflector.get<string[]>(
        'permissions',
        controller.findOne,
      );
      expect(readAllPerms).toContain(CONTENT_READ);
      expect(readOnePerms).toContain(CONTENT_READ);
    });

    it('update() y reorder() deben exigir permiso CONTENT_WRITE', () => {
      const updatePerms = reflector.get<string[]>(
        'permissions',
        controller.update,
      );
      const reorderPerms = reflector.get<string[]>(
        'permissions',
        controller.reorder,
      );
      expect(updatePerms).toContain(CONTENT_WRITE);
      expect(reorderPerms).toContain(CONTENT_WRITE);
    });

    it('remove() debe exigir permiso CONTENT_DELETE', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.remove,
      );
      expect(permissions).toContain(CONTENT_DELETE);
    });
  });

  describe('Endpoints del Controlador', () => {
    it('create() debe invocar heroBannerAdminService.create con dto, archivo y userContext', async () => {
      const dto: CreateHeroBannerDto = {
        link: '/catalogo',
        position: 1,
        isActive: true,
      };

      const result = await controller.create(dto, mockFile, mockUserReq);

      expect(service.create).toHaveBeenCalledWith(
        dto,
        mockFile,
        expect.objectContaining({
          userId: 'admin-id-1',
          email: 'admin@enterprise.com',
          ipAddress: '127.0.0.1',
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockResponseDto);
    });

    it('findAll() debe retornar listado dentro del envelope estándar', async () => {
      const result = await controller.findAll();

      expect(service.findAllAdmin).toHaveBeenCalled();
      expect(result.success).toBe(true);
      expect(result.data).toEqual([mockResponseDto]);
      expect(result.timestamp).toBeDefined();
    });

    it('reorder() debe invocar heroBannerService.reorderHeroBanners con dto y userContext', async () => {
      const dto = {
        items: [{ id: validId, position: 1 }],
      };

      const result = await controller.reorder(dto as any, mockUserReq);

      expect(heroBannerServiceMock.reorderHeroBanners).toHaveBeenCalledWith(
        dto,
        expect.objectContaining({
          userId: 'admin-id-1',
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual([mockResponseDto]);
    });

    it('findOne() debe invocar service.findById con el ID proporcionado', async () => {
      const result = await controller.findOne(validId);

      expect(service.findById).toHaveBeenCalledWith(validId);
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockResponseDto);
    });

    it('update() debe invocar service.update con id, dto, archivo y userContext', async () => {
      const dto: UpdateHeroBannerDto = { link: '/ofertas' };

      const result = await controller.update(
        validId,
        dto,
        mockFile,
        mockUserReq,
      );

      expect(service.update).toHaveBeenCalledWith(
        validId,
        dto,
        mockFile,
        expect.objectContaining({
          userId: 'admin-id-1',
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockResponseDto);
    });

    it('remove() debe invocar heroBannerService.deleteHeroBanner con id y userContext', async () => {
      const result = await controller.remove(validId, mockUserReq);

      expect(heroBannerServiceMock.deleteHeroBanner).toHaveBeenCalledWith(
        validId,
        expect.objectContaining({
          userId: 'admin-id-1',
        }),
      );
      expect(result.success).toBe(true);
    });
  });
});
