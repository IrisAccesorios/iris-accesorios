import { Test, TestingModule } from '@nestjs/testing';
import { HeroBannerPublicController } from './hero-banner-public.controller';
import { HeroBannerService } from '../services/hero-banner.service';
import { PublicHeroBannerResponseDto } from '../dto/public-hero-banner-response.dto';

describe('HeroBannerPublicController (*.spec.ts)', () => {
  let controller: HeroBannerPublicController;
  let service: jest.Mocked<Partial<HeroBannerService>>;

  const mockPublicBanners: PublicHeroBannerResponseDto[] = [
    {
      id: '550e8400-e29b-41d4-a716-446655440001',
      link: '/promociones',
      position: 1,
      image: {
        publicUrl: 'http://localhost:3000/uploads/hero1.webp',
        alt: 'Banner 1',
        widthPx: 1920,
        heightPx: 600,
      },
    },
    {
      id: '550e8400-e29b-41d4-a716-446655440002',
      link: null,
      position: 2,
      image: {
        publicUrl: 'http://localhost:3000/uploads/hero2.webp',
        alt: 'Hero banner',
        widthPx: 1920,
        heightPx: 600,
      },
    },
  ];

  beforeEach(async () => {
    service = {
      findPublicHeroBanners: jest.fn().mockResolvedValue(mockPublicBanners),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HeroBannerPublicController],
      providers: [
        {
          provide: HeroBannerService,
          useValue: service,
        },
      ],
    }).compile();

    controller = module.get<HeroBannerPublicController>(
      HeroBannerPublicController,
    );
  });

  describe('Seguridad Pública', () => {
    it('no debe tener guardias de autenticación a nivel de controlador', () => {
      const guards = Reflect.getMetadata('__guards__', HeroBannerPublicController);
      expect(guards).toBeUndefined();
    });
  });

  describe('GET / (getPublicBanners)', () => {
    it('debe invocar heroBannerService.findPublicHeroBanners y retornar la lista de banners', async () => {
      const result = await controller.getPublicBanners();

      expect(service.findPublicHeroBanners).toHaveBeenCalledTimes(1);
      expect(result).toEqual(mockPublicBanners);
      expect(result).toHaveLength(2);
      expect(result[0].position).toBe(1);
      expect(result[1].position).toBe(2);
    });
  });
});
