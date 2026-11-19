import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ContentTermsAdminController } from './content-terms-admin.controller';
import { ContentTermsService } from '../services/content-terms.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard as PermissionGuard } from '../../../common/guards/permissions.guard';
import {
  LegalDocumentType,
  LegalDocumentStatus,
  LegalBlockType,
} from '../enums/legal-document.enum';
import { TermsAdminResponseDto } from '../dto/terms-admin-response.dto';
import { UpdateLegalDocumentDto } from '../dto/update-legal-document.dto';

describe('ContentTermsAdminController (*.spec.ts)', () => {
  let controller: ContentTermsAdminController;
  let service: jest.Mocked<Partial<ContentTermsService>>;
  let reflector: Reflector;

  const mockAdminTermsDto: TermsAdminResponseDto = {
    id: '770e8400-e29b-41d4-a716-446655440000',
    type: LegalDocumentType.TERMS,
    status: LegalDocumentStatus.DRAFT,
    draftContent: {
      title: 'Términos y Condiciones Borrador',
      sections: [
        {
          heading: '1. Introducción',
          order: 1,
          blocks: [
            {
              type: LegalBlockType.PARAGRAPH,
              text: 'Texto de prueba de borrador.',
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
      getAdminTerms: jest.fn().mockResolvedValue(mockAdminTermsDto),
      updateTermsDraft: jest.fn().mockResolvedValue(mockAdminTermsDto),
      publishTerms: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentTermsAdminController],
      providers: [
        { provide: ContentTermsService, useValue: service },
        Reflector,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ContentTermsAdminController>(
      ContentTermsAdminController,
    );
    reflector = module.get<Reflector>(Reflector);
  });

  describe('Seguridad y Metadatos RBAC', () => {
    it('debe tener aplicados los guardias JwtAuthGuard y PermissionGuard a nivel de controlador', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        ContentTermsAdminController,
      );
      expect(guards).toBeDefined();
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(PermissionGuard);
    });

    it('getAdminTerms() debe requerir permiso CONTENT_READ', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.getAdminTerms,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain('CONTENT_READ');
    });

    it('updateTermsDraft() debe requerir permiso CONTENT_WRITE', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.updateTermsDraft,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain('CONTENT_WRITE');
    });

    it('publishTerms() debe requerir permiso CONTENT_PUBLISH', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.publishTerms,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain('CONTENT_PUBLISH');
    });
  });

  describe('Endpoints del Controlador', () => {
    it('getAdminTerms() debe retornar el documento administrativo dentro de un envelope estándar', async () => {
      const result = await controller.getAdminTerms();

      expect(service.getAdminTerms).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockAdminTermsDto);
      expect(result.timestamp).toBeDefined();
    });

    it('updateTermsDraft() debe extraer userContext y actualizar el borrador', async () => {
      const dto: UpdateLegalDocumentDto = {
        content: {
          title: 'Nuevo Título',
          sections: [],
        },
      };

      const result = await controller.updateTermsDraft(dto, mockUserReq);

      expect(service.updateTermsDraft).toHaveBeenCalledWith(
        dto,
        expect.objectContaining({
          userId: 'admin-uuid-1',
          email: 'admin@enterprise.com',
          ipAddress: '192.168.1.100',
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockAdminTermsDto);
    });

    it('publishTerms() debe invocar service.publishTerms y retornar mensaje de confirmación', async () => {
      const result = await controller.publishTerms(mockUserReq);

      expect(service.publishTerms).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'admin-uuid-1',
          email: 'admin@enterprise.com',
          ipAddress: '192.168.1.100',
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data.message).toBe(
        'Términos y Condiciones publicados exitosamente',
      );
    });
  });
});
