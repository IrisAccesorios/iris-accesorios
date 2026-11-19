import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ContentServicesAdminController } from './content-services-admin.controller';
import { ContentServicesAdminService } from '../services/content-services-admin.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ContentServiceStatus } from '../enums/content-service-status.enum';
import { ContentServiceResponseDto } from '../dto/content-service-response.dto';

describe('ContentServicesAdminController (*.spec.ts)', () => {
  let controller: ContentServicesAdminController;
  let service: jest.Mocked<Partial<ContentServicesAdminService>>;
  let reflector: Reflector;

  const mockResponseDto: ContentServiceResponseDto = {
    id: '550e8400-e29b-41d4-a716-446655440001',
    title: 'Consultoría en Nube',
    description: 'Transformación digital y modernización de infraestructura.',
    position: 1,
    status: ContentServiceStatus.PUBLISHED,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    image: {
      id: '550e8400-e29b-41d4-a716-446655440000',
      publicUrl: 'https://cdn.enterprise.com/content/services/cloud.png',
      widthPx: 600,
      heightPx: 800,
      originalName: 'cloud.png',
    },
  };

  const mockUserReq = {
    user: { id: 'admin-1', email: 'admin@enterprise.com', roles: ['ADMIN'] },
    ip: '127.0.0.1',
    headers: { 'user-agent': 'Jest-Agent' },
  };

  beforeEach(async () => {
    service = {
      findAllAdmin: jest.fn().mockResolvedValue([mockResponseDto]),
      create: jest.fn().mockResolvedValue(mockResponseDto),
      update: jest.fn().mockResolvedValue(mockResponseDto),
      delete: jest
        .fn()
        .mockResolvedValue({ success: true, message: 'Servicio eliminado.' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentServicesAdminController],
      providers: [
        { provide: ContentServicesAdminService, useValue: service },
        Reflector,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ContentServicesAdminController>(
      ContentServicesAdminController,
    );
    reflector = module.get<Reflector>(Reflector);
  });

  it('debe estar definido', () => {
    expect(controller).toBeDefined();
  });

  describe('findAll()', () => {
    it('debe llamar a service.findAllAdmin() y envolver el resultado', async () => {
      const result = await controller.findAll();

      expect(service.findAllAdmin).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      expect(result.data).toEqual([mockResponseDto]);
      expect(result.timestamp).toBeDefined();
    });

    it('debe exigir permiso CONTENT_READ en metadata', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.findAll,
      );
      expect(permissions).toContain('CONTENT_READ');
    });
  });

  describe('create()', () => {
    it('debe invocar service.create con el DTO, archivo y contexto de usuario', async () => {
      const dto = {
        title: 'Nuevo Servicio',
        description: 'Descripción detallada',
        status: ContentServiceStatus.DRAFT,
      };

      const result = await controller.create(dto, undefined, mockUserReq);

      expect(service.create).toHaveBeenCalledWith(
        dto,
        undefined,
        expect.objectContaining({
          userId: 'admin-1',
          email: 'admin@enterprise.com',
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockResponseDto);
    });

    it('debe exigir permiso CONTENT_WRITE en metadata', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.create,
      );
      expect(permissions).toContain('CONTENT_WRITE');
    });
  });

  describe('update()', () => {
    it('debe invocar service.update con el id, DTO y archivo', async () => {
      const dto = { title: 'Título Modificado' };
      const id = '550e8400-e29b-41d4-a716-446655440001';

      const result = await controller.update(id, dto, undefined, mockUserReq);

      expect(service.update).toHaveBeenCalledWith(
        id,
        dto,
        undefined,
        expect.objectContaining({ userId: 'admin-1' }),
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockResponseDto);
    });

    it('Test 4: debe rechazar con BadRequestException si se envía simultáneamente un archivo y removeImage === true', async () => {
      const mockFile = {
        buffer: Buffer.from('data'),
        originalname: 'file.png',
        mimetype: 'image/png',
      } as Express.Multer.File;

      await expect(
        controller.update(
          '550e8400-e29b-41d4-a716-446655440001',
          { removeImage: true },
          mockFile,
          mockUserReq,
        ),
      ).rejects.toThrow(
        'No se puede enviar un archivo de imagen y solicitar su remoción al mismo tiempo',
      );
      expect(service.update).not.toHaveBeenCalled();
    });

    it('debe exigir permiso CONTENT_WRITE en metadata', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.update,
      );
      expect(permissions).toContain('CONTENT_WRITE');
    });
  });

  describe('reorder()', () => {
    it('debe invocar service.reorderServices con el DTO y envolver la respuesta', async () => {
      const dto = {
        items: [
          { id: '550e8400-e29b-41d4-a716-446655440001', position: 1 },
          { id: '550e8400-e29b-41d4-a716-446655440002', position: 2 },
        ],
      };

      (service.reorderServices as jest.Mock) = jest
        .fn()
        .mockResolvedValue([mockResponseDto]);

      const result = await controller.reorder(dto, mockUserReq);

      expect(service.reorderServices).toHaveBeenCalledWith(
        dto,
        expect.objectContaining({ userId: 'admin-1' }),
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual([mockResponseDto]);
    });

    it('debe exigir permiso CONTENT_WRITE en metadata', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.reorder,
      );
      expect(permissions).toContain('CONTENT_WRITE');
    });
  });

  describe('delete()', () => {
    it('debe invocar service.delete con el ID proporcionado', async () => {
      const id = '550e8400-e29b-41d4-a716-446655440001';

      const result = await controller.delete(id, mockUserReq);

      expect(service.delete).toHaveBeenCalledWith(
        id,
        expect.objectContaining({ userId: 'admin-1' }),
      );
      expect(result.success).toBe(true);
      expect(result.data.success).toBe(true);
    });

    it('debe exigir permiso CONTENT_DELETE en metadata', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.delete,
      );
      expect(permissions).toContain('CONTENT_DELETE');
    });
  });
});
