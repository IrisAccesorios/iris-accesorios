import { Test, TestingModule } from '@nestjs/testing';
import { ContentPrivacyPublicController } from './content-privacy-public.controller';
import { ContentPrivacyService } from '../services/content-privacy.service';
import { PublicPrivacyResponseDto } from '../dto/public-privacy-response.dto';
import { LegalBlockType } from '../enums/legal-document.enum';

describe('ContentPrivacyPublicController (*.spec.ts)', () => {
  let controller: ContentPrivacyPublicController;
  let service: jest.Mocked<Partial<ContentPrivacyService>>;

  const mockPublicPrivacyDto: PublicPrivacyResponseDto = {
    versionId: 'privacy-v1-uuid',
    title: 'Política de Privacidad y Tratamiento de Datos',
    sections: [
      {
        heading: '1. Recolección de Datos',
        order: 1,
        blocks: [
          {
            type: LegalBlockType.PARAGRAPH,
            text: 'Texto de prueba de política de privacidad pública.',
          },
        ],
      },
    ],
    publishedAt: new Date('2026-09-25T12:00:00Z'),
  };

  beforeEach(async () => {
    service = {
      getPublicPrivacy: jest.fn().mockResolvedValue(mockPublicPrivacyDto),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentPrivacyPublicController],
      providers: [{ provide: ContentPrivacyService, useValue: service }],
    }).compile();

    controller = module.get<ContentPrivacyPublicController>(
      ContentPrivacyPublicController,
    );
  });

  describe('Seguridad Pública', () => {
    it('no debe tener guardias de autenticación a nivel de controlador', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        ContentPrivacyPublicController,
      );
      expect(guards).toBeUndefined();
    });
  });

  describe('GET / (getPublicPrivacy)', () => {
    it('debe retornar la política pública sin exponer identificadores internos ni borrador', async () => {
      const result = await controller.getPublicPrivacy();

      expect(service.getPublicPrivacy).toHaveBeenCalledTimes(1);
      expect(result).toEqual(mockPublicPrivacyDto);
      expect(result.title).toBe(
        'Política de Privacidad y Tratamiento de Datos',
      );
      expect(result.sections).toHaveLength(1);
      expect(result.publishedAt).toEqual(mockPublicPrivacyDto.publishedAt);

      expect((result as any).id).toBeUndefined();
      expect((result as any).status).toBeUndefined();
      expect((result as any).draftContent).toBeUndefined();
      expect((result as any).lastUpdatedAt).toBeUndefined();
    });
  });
});
