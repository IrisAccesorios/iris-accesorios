import { Test, TestingModule } from '@nestjs/testing';
import { HomeShowcasePublicController } from './home-showcase-public.controller';
import { HomeShowcaseService } from '../services/home-showcase.service';
import { HomeProductCardResponseDto } from '../dto/home-product-card-response.dto';
import { HomeShowcaseQueryDto } from '../dto/home-showcase-query.dto';

describe('HomeShowcasePublicController (*.spec.ts)', () => {
  let controller: HomeShowcasePublicController;
  let service: jest.Mocked<Partial<HomeShowcaseService>>;

  const mockProductCard: HomeProductCardResponseDto = {
    id: 'prod-uuid-1',
    name: 'Teclado Mecánico RGB',
    slug: 'teclado-mecanico-rgb',
    price: 89.99,
    originalPrice: null,
    discountPercentage: null,
    mainImageUrl: 'https://cdn.enterprise.com/teclado.webp',
    badge: 'MÁS VENDIDO',
  };

  beforeEach(async () => {
    service = {
      getBestSellers: jest.fn().mockResolvedValue([mockProductCard]),
      getNewArrivals: jest.fn().mockResolvedValue([mockProductCard]),
      getOffers: jest.fn().mockResolvedValue([mockProductCard]),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HomeShowcasePublicController],
      providers: [{ provide: HomeShowcaseService, useValue: service }],
    }).compile();

    controller = module.get<HomeShowcasePublicController>(
      HomeShowcasePublicController,
    );
  });

  describe('Seguridad Pública', () => {
    it('no debe tener guardias de autenticación a nivel de controlador', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        HomeShowcasePublicController,
      );
      expect(guards).toBeUndefined();
    });
  });

  describe('GET /best-sellers', () => {
    it('debe invocar service.getBestSellers con el limit recibido y retornar envelope estándar', async () => {
      const query: HomeShowcaseQueryDto = { limit: 12 };
      const result = await controller.getBestSellers(query);

      expect(service.getBestSellers).toHaveBeenCalledWith(12);
      expect(result.success).toBe(true);
      expect(result.data).toEqual([mockProductCard]);
      expect(result.timestamp).toBeDefined();
    });

    it('Subtarea 14: debe retornar envelope con data [] cuando no hay ventas', async () => {
      (service.getBestSellers as jest.Mock).mockResolvedValueOnce([]);

      const result = await controller.getBestSellers({ limit: 8 });

      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
      expect(result.timestamp).toBeDefined();
    });
  });

  describe('GET /new-arrivals', () => {
    it('debe invocar service.getNewArrivals con el limit recibido y retornar envelope estándar', async () => {
      const query: HomeShowcaseQueryDto = { limit: 5 };
      const result = await controller.getNewArrivals(query);

      expect(service.getNewArrivals).toHaveBeenCalledWith(5);
      expect(result.success).toBe(true);
      expect(result.data).toEqual([mockProductCard]);
      expect(result.timestamp).toBeDefined();
    });

    it('Subtarea 14: debe retornar envelope con data [] cuando no hay novedades', async () => {
      (service.getNewArrivals as jest.Mock).mockResolvedValueOnce([]);

      const result = await controller.getNewArrivals({ limit: 8 });

      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });
  });

  describe('GET /offers', () => {
    it('debe invocar service.getOffers con el limit recibido y retornar envelope estándar', async () => {
      const query: HomeShowcaseQueryDto = { limit: 15 };
      const result = await controller.getOffers(query);

      expect(service.getOffers).toHaveBeenCalledWith(15);
      expect(result.success).toBe(true);
      expect(result.data).toEqual([mockProductCard]);
      expect(result.timestamp).toBeDefined();
    });

    it('Subtarea 14: debe retornar envelope con data [] cuando no hay ofertas vigentes', async () => {
      (service.getOffers as jest.Mock).mockResolvedValueOnce([]);

      const result = await controller.getOffers({ limit: 8 });

      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });
  });
});
