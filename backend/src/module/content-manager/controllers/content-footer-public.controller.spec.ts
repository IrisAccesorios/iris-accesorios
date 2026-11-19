import { Test, TestingModule } from '@nestjs/testing';
import { ContentFooterPublicController } from './content-footer-public.controller';
import { ContentFooterService } from '../services/content-footer.service';
import { PublicFooterResponseDto } from '../dto/footer-response.dto';

describe('ContentFooterPublicController (*.spec.ts)', () => {
  let controller: ContentFooterPublicController;
  let service: jest.Mocked<Partial<ContentFooterService>>;

  const mockPublicFooterDto: PublicFooterResponseDto = {
    address: 'Av. Paseo de la Reforma 222, CDMX',
    email: 'info@enterprise.com',
    phone: '+52 55 5555 1234',
    facebookUrl: 'https://facebook.com/enterprise',
    instagramUrl: 'https://instagram.com/enterprise',
    tiktokUrl: 'https://tiktok.com/@enterprise',
    xUrl: 'https://x.com/enterprise',
    description: 'Líderes en transformación digital y consultoría.',
  };

  beforeEach(async () => {
    service = {
      getFooterPublic: jest.fn().mockResolvedValue(mockPublicFooterDto),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentFooterPublicController],
      providers: [{ provide: ContentFooterService, useValue: service }],
    }).compile();

    controller = module.get<ContentFooterPublicController>(
      ContentFooterPublicController,
    );
  });

  describe('Seguridad Pública', () => {
    it('no debe tener guardias de autenticación a nivel de controlador', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        ContentFooterPublicController,
      );
      expect(guards).toBeUndefined();
    });
  });

  describe('GET / (getFooterPublic)', () => {
    it('debe retornar la configuración pública sin exponer identificadores internos', async () => {
      const result = await controller.getFooterPublic();

      expect(service.getFooterPublic).toHaveBeenCalledTimes(1);
      expect(result).toEqual(mockPublicFooterDto);
      expect((result as any).id).toBeUndefined();
      expect((result as any).singletonKey).toBeUndefined();
      expect((result as any).createdAt).toBeUndefined();
      expect((result as any).updatedAt).toBeUndefined();
    });

    it('debe propagar NotFoundException si no existe configuración pública', async () => {
      (service.getFooterPublic as jest.Mock).mockRejectedValue(
        new Error('Configuración de pie de página no encontrada'),
      );

      await expect(controller.getFooterPublic()).rejects.toThrow(
        'Configuración de pie de página no encontrada',
      );
    });
  });
});
