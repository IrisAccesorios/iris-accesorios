import { Test, TestingModule } from '@nestjs/testing';
import { ContentTermsPublicController } from './content-terms-public.controller';
import { ContentTermsService } from '../services/content-terms.service';
import { PublicTermsResponseDto } from '../dto/public-terms-response.dto';
import { LegalBlockType } from '../enums/legal-document.enum';

describe('ContentTermsPublicController (*.spec.ts)', () => {
  let controller: ContentTermsPublicController;
  let service: jest.Mocked<Partial<ContentTermsService>>;

  const mockPublicTermsDto: PublicTermsResponseDto = {
    versionId: 'terms-v1-uuid',
    title: 'Términos y Condiciones Generales',
    sections: [
      {
        heading: '1. Aceptación',
        order: 1,
        blocks: [
          {
            type: LegalBlockType.PARAGRAPH,
            text: 'Texto de prueba de términos públicos.',
          },
        ],
      },
    ],
    publishedAt: new Date('2026-09-25T12:00:00Z'),
  };

  beforeEach(async () => {
    service = {
      getPublicTerms: jest.fn().mockResolvedValue(mockPublicTermsDto),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentTermsPublicController],
      providers: [{ provide: ContentTermsService, useValue: service }],
    }).compile();

    controller = module.get<ContentTermsPublicController>(
      ContentTermsPublicController,
    );
  });

  describe('Seguridad Pública', () => {
    it('no debe tener guardias de autenticación a nivel de controlador', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        ContentTermsPublicController,
      );
      expect(guards).toBeUndefined();
    });
  });

  describe('GET / (getPublicTerms)', () => {
    it('debe retornar los términos públicos sin exponer identificadores internos ni borrador', async () => {
      const result = await controller.getPublicTerms();

      expect(service.getPublicTerms).toHaveBeenCalledTimes(1);
      expect(result).toEqual(mockPublicTermsDto);
      expect(result.title).toBe('Términos y Condiciones Generales');
      expect(result.sections).toHaveLength(1);
      expect(result.publishedAt).toEqual(mockPublicTermsDto.publishedAt);

      expect((result as any).id).toBeUndefined();
      expect((result as any).status).toBeUndefined();
      expect((result as any).draftContent).toBeUndefined();
      expect((result as any).lastUpdatedAt).toBeUndefined();
    });
  });
});
