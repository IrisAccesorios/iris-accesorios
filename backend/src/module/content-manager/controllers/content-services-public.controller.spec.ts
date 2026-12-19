import { Test, TestingModule } from '@nestjs/testing';
import { ContentServicesPublicController } from './content-services-public.controller';
import { ContentServicesAdminService } from '../services/content-services-admin.service';
import { PublicContentServiceResponseDto } from '../dto/public-content-service-response.dto';

describe('ContentServicesPublicController (*.spec.ts)', () => {
  let controller: ContentServicesPublicController;
  let service: jest.Mocked<Partial<ContentServicesAdminService>>;

  const mockPublicServices: PublicContentServiceResponseDto[] = [
    {
      id: '550e8400-e29b-41d4-a716-446655440001',
      title: 'Consultoría Cloud',
      description: 'Arquitectura escalable en nube.',
      position: 1,
      image: {
        publicUrl: 'https://cdn.example.com/assets/cloud.png',
        alt: 'Consultoría Cloud',
        widthPx: 600,
        heightPx: 800,
      },
    },
    {
      id: '550e8400-e29b-41d4-a716-446655440002',
      title: 'DevOps & CI/CD',
      description: 'Automatización de pipelines.',
      position: 2,
      image: null,
    },
  ];

  beforeEach(async () => {
    service = {
      findPublicServices: jest.fn().mockResolvedValue(mockPublicServices),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentServicesPublicController],
      providers: [
        {
          provide: ContentServicesAdminService,
          useValue: service,
        },
      ],
    }).compile();

    controller = module.get<ContentServicesPublicController>(
      ContentServicesPublicController,
    );
  });

  describe('Seguridad Pública', () => {
    it('no debe requerir guardias de autenticación a nivel de controlador', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        ContentServicesPublicController,
      );
      expect(guards).toBeUndefined();
    });
  });

  describe('getPublicServices()', () => {
    it('debe invocar findPublicServices() y retornar el catálogo público ordenado', async () => {
      const result = await controller.getPublicServices();

      expect(service.findPublicServices).toHaveBeenCalledTimes(1);
      expect(result).toEqual(mockPublicServices);
      expect(result[0].position).toBe(1);
      expect(result[1].position).toBe(2);
    });
  });
});
