import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ContentFooterAdminController } from './content-footer-admin.controller';
import { ContentFooterService } from '../services/content-footer.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard as PermissionGuard } from '../../../common/guards/permissions.guard';
import { FooterAdminResponseDto } from '../dto/footer-response.dto';
import { UpdateFooterDto } from '../dto/update-footer.dto';

describe('ContentFooterAdminController (*.spec.ts)', () => {
  let controller: ContentFooterAdminController;
  let service: jest.Mocked<Partial<ContentFooterService>>;
  let reflector: Reflector;

  const mockAdminFooterDto: FooterAdminResponseDto = {
    id: 'f007e400-e29b-41d4-a716-446655440000',
    singletonKey: 1,
    address: 'Av. Paseo de la Reforma 222, CDMX',
    email: 'contacto@enterprise.com',
    phone: '+52 55 1234 5678',
    facebookUrl: 'https://facebook.com/enterprise',
    instagramUrl: 'https://instagram.com/enterprise',
    tiktokUrl: 'https://tiktok.com/@enterprise',
    xUrl: 'https://x.com/enterprise',
    description: 'Descripción institucional corporativa',
    createdAt: new Date('2026-09-01T00:00:00Z'),
    updatedAt: new Date('2026-09-02T00:00:00Z'),
  };

  const mockUserReq = {
    user: {
      id: 'admin-uuid-1',
      email: 'admin@enterprise.com',
      roles: ['ADMIN'],
    },
    ip: '192.168.1.50',
    headers: { 'user-agent': 'JestTestRunner/1.0' },
  };

  beforeEach(async () => {
    service = {
      getFooterAdmin: jest.fn().mockResolvedValue(mockAdminFooterDto),
      updateFooter: jest.fn().mockResolvedValue(mockAdminFooterDto),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentFooterAdminController],
      providers: [
        { provide: ContentFooterService, useValue: service },
        Reflector,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ContentFooterAdminController>(
      ContentFooterAdminController,
    );
    reflector = module.get<Reflector>(Reflector);
  });

  describe('Seguridad y Metadatos RBAC', () => {
    it('debe tener aplicados los guardias JwtAuthGuard y PermissionGuard a nivel de controlador', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        ContentFooterAdminController,
      );
      expect(guards).toBeDefined();
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(PermissionGuard);
    });

    it('getFooterAdmin() debe requerir permiso CONTENT_READ', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.getFooterAdmin,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain('CONTENT_READ');
    });

    it('updateFooter() debe requerir permiso CONTENT_WRITE', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.updateFooter,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain('CONTENT_WRITE');
    });
  });

  describe('Endpoints del Controlador', () => {
    it('getFooterAdmin() debe invocar service.getFooterAdmin y retornar envelope estándar', async () => {
      const result = await controller.getFooterAdmin();

      expect(service.getFooterAdmin).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockAdminFooterDto);
      expect(result.timestamp).toBeDefined();
    });

    it('updateFooter() debe extraer userContext, llamar a service.updateFooter y retornar envelope estándar', async () => {
      const dto: UpdateFooterDto = {
        phone: '+503 2222-0000',
        email: 'nuevo@empresa.com',
      };

      const result = await controller.updateFooter(dto, mockUserReq);

      expect(service.updateFooter).toHaveBeenCalledWith(
        dto,
        expect.objectContaining({
          userId: 'admin-uuid-1',
          email: 'admin@enterprise.com',
          ipAddress: '192.168.1.50',
          userAgent: 'JestTestRunner/1.0',
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockAdminFooterDto);
      expect(result.timestamp).toBeDefined();
    });

    it('getFooterAdmin() debe propagar error si el servicio falla', async () => {
      service.getFooterAdmin!.mockRejectedValue(
        new Error('Configuración de pie de página no encontrada'),
      );

      await expect(controller.getFooterAdmin()).rejects.toThrow(
        'Configuración de pie de página no encontrada',
      );
    });

    it('updateFooter() debe propagar error si el servicio falla', async () => {
      service.updateFooter!.mockRejectedValue(
        new Error('Fallo en la base de datos'),
      );

      await expect(
        controller.updateFooter({ phone: '+503 2222-0000' }, mockUserReq),
      ).rejects.toThrow('Fallo en la base de datos');
    });
  });
});
