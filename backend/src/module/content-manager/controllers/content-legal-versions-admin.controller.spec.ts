import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ContentLegalVersionsAdminController } from './content-legal-versions-admin.controller';
import { LegalAcceptanceService } from '../../legal/services/legal-acceptance.service';
import { LegalDocType } from '../../legal/dto/legal-acceptance.dto';
import { REQUIRE_ANY_PERMISSION_KEY } from '../../../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';

describe('ContentLegalVersionsAdminController (*.spec.ts)', () => {
  let controller: ContentLegalVersionsAdminController;
  let legalAcceptanceService: jest.Mocked<Partial<LegalAcceptanceService>>;
  let reflector: Reflector;

  const mockVersionData = {
    documentType: LegalDocType.TERMS,
    versionId: 'cf929a8e-9d5a-4686-9d28-526342a3ec79',
    title: 'Términos y condiciones',
    publishedAt: '2026-11-18T18:00:00.000Z',
    sections: [
      {
        heading: '1. Aceptación',
        order: 1,
        blocks: [
          {
            type: 'PARAGRAPH' as any,
            text: 'Texto de prueba de versión histórica.',
          },
        ],
      },
    ],
  };

  beforeEach(async () => {
    legalAcceptanceService = {
      findLegalDocumentVersion: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentLegalVersionsAdminController],
      providers: [
        {
          provide: LegalAcceptanceService,
          useValue: legalAcceptanceService,
        },
      ],
    }).compile();

    controller = module.get<ContentLegalVersionsAdminController>(
      ContentLegalVersionsAdminController,
    );
    reflector = module.get<Reflector>(Reflector);
  });

  it('debe estar definido', () => {
    expect(controller).toBeDefined();
  });

  describe('Seguridad y Decoradores (BE-03)', () => {
    it('debe contar con guards JwtAuthGuard y PermissionsGuard a nivel de clase', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        ContentLegalVersionsAdminController,
      );
      expect(guards).toBeDefined();
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(PermissionsGuard);
    });

    it('debe exigir al menos uno de los permisos customers:read, orders:read o content:read', () => {
      const permissions = reflector.get<string[]>(
        REQUIRE_ANY_PERMISSION_KEY,
        controller.getHistoricalVersion,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain('customers:read');
      expect(permissions).toContain('orders:read');
      expect(permissions).toContain('content:read');
    });
  });

  describe('GET /admin/content/legal/versions/:versionId', () => {
    it('debe retornar la versión histórica con formato exitoso (200 OK)', async () => {
      (
        legalAcceptanceService.findLegalDocumentVersion as jest.Mock
      ).mockResolvedValue(mockVersionData);

      const result = await controller.getHistoricalVersion(
        'cf929a8e-9d5a-4686-9d28-526342a3ec79',
      );

      expect(result).toEqual({
        success: true,
        data: mockVersionData,
      });
      expect(
        legalAcceptanceService.findLegalDocumentVersion,
      ).toHaveBeenCalledWith('cf929a8e-9d5a-4686-9d28-526342a3ec79');
    });

    it('debe propagar BadRequestException (400) si el formato del versionId es inválido', async () => {
      (
        legalAcceptanceService.findLegalDocumentVersion as jest.Mock
      ).mockRejectedValue(
        new BadRequestException({
          code: 'INVALID_LEGAL_VERSION_ID',
          message: 'Identificador de versión legal inválido',
        }),
      );

      await expect(
        controller.getHistoricalVersion('invalid version with spaces!'),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe propagar NotFoundException (404) si la versión no existe en el historial del CMS', async () => {
      (
        legalAcceptanceService.findLegalDocumentVersion as jest.Mock
      ).mockRejectedValue(
        new NotFoundException({
          code: 'LEGAL_DOCUMENT_VERSION_NOT_FOUND',
          message:
            'La versión solicitada carece de contenido histórico recuperable',
        }),
      );

      await expect(
        controller.getHistoricalVersion('00000000-0000-0000-0000-000000000000'),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
