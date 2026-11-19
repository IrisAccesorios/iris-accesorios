import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ContentPrivacyAdminController } from './content-privacy-admin.controller';
import { ContentPrivacyService } from '../services/content-privacy.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard as PermissionGuard } from '../../../common/guards/permissions.guard';
import {
  LegalDocumentType,
  LegalDocumentStatus,
  LegalBlockType,
} from '../enums/legal-document.enum';
import { PrivacyAdminResponseDto } from '../dto/privacy-admin-response.dto';
import { UpdateLegalDocumentDto } from '../dto/update-legal-document.dto';

describe('ContentPrivacyAdminController (*.spec.ts)', () => {
  let controller: ContentPrivacyAdminController;
  let service: jest.Mocked<Partial<ContentPrivacyService>>;
  let reflector: Reflector;

  const mockAdminPrivacyDto: PrivacyAdminResponseDto = {
    id: '880e8400-e29b-41d4-a716-446655440001',
    type: LegalDocumentType.PRIVACY,
    status: LegalDocumentStatus.DRAFT,
    draftContent: {
      title: 'Política de Privacidad Borrador',
      sections: [
        {
          heading: '1. Recolección de Datos',
          order: 1,
          blocks: [
            {
              type: LegalBlockType.PARAGRAPH,
              text: 'Texto de prueba de borrador de privacidad.',
            },
          ],
        },
      ],
    },
    publishedAt: null,
    lastUpdatedAt: new Date('2026-09-25T10:00:00Z'),
    createdAt: new Date('2026-09-24T10:00:00Z'),
  };

  const mockUserReq = {
    user: {
      id: 'admin-uuid-1',
      email: 'admin@enterprise.com',
      roles: ['ADMIN'],
    },
    ip: '192.168.1.100',
    headers: { 'user-agent': 'JestTestRunner' },
  };

  beforeEach(async () => {
    service = {
      getAdminPrivacy: jest.fn().mockResolvedValue(mockAdminPrivacyDto),
      updatePrivacyDraft: jest.fn().mockResolvedValue(mockAdminPrivacyDto),
      publishPrivacy: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentPrivacyAdminController],
      providers: [
        { provide: ContentPrivacyService, useValue: service },
        Reflector,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ContentPrivacyAdminController>(
      ContentPrivacyAdminController,
    );
    reflector = module.get<Reflector>(Reflector);
  });

  describe('Seguridad y Metadatos RBAC', () => {
    it('debe tener aplicados los guardias JwtAuthGuard y PermissionGuard a nivel de controlador', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        ContentPrivacyAdminController,
      );
      expect(guards).toBeDefined();
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(PermissionGuard);
    });

    it('getAdminPrivacy() debe requerir permiso CONTENT_READ', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.getAdminPrivacy,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain('CONTENT_READ');
    });

    it('updatePrivacyDraft() debe requerir permiso CONTENT_WRITE', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.updatePrivacyDraft,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain('CONTENT_WRITE');
    });

    it('publishPrivacy() debe requerir permiso CONTENT_PUBLISH', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.publishPrivacy,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain('CONTENT_PUBLISH');
    });
  });

  describe('Endpoints del Controlador', () => {
    it('getAdminPrivacy() debe retornar el documento administrativo dentro de un envelope estándar', async () => {
      const result = await controller.getAdminPrivacy();

      expect(service.getAdminPrivacy).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockAdminPrivacyDto);
      expect(result.timestamp).toBeDefined();
    });

    it('updatePrivacyDraft() debe extraer userContext y actualizar el borrador', async () => {
      const dto: UpdateLegalDocumentDto = {
        content: {
          title: 'Nuevo Título de Privacidad',
          sections: [],
        },
      };

      const result = await controller.updatePrivacyDraft(dto, mockUserReq);

      expect(service.updatePrivacyDraft).toHaveBeenCalledWith(
        dto,
        expect.objectContaining({
          userId: 'admin-uuid-1',
          email: 'admin@enterprise.com',
          ipAddress: '192.168.1.100',
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockAdminPrivacyDto);
    });

    it('publishPrivacy() debe invocar service.publishPrivacy y retornar mensaje de confirmación', async () => {
      const result = await controller.publishPrivacy(mockUserReq);

      expect(service.publishPrivacy).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'admin-uuid-1',
          email: 'admin@enterprise.com',
          ipAddress: '192.168.1.100',
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data.message).toBe(
        'Política de Privacidad publicada exitosamente',
      );
    });
  });
});
