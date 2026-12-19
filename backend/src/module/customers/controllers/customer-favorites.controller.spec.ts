import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { CustomerFavoritesController } from './customer-favorites.controller';
import { CustomerFavoritesService } from '../customer-favorites.service';

describe('CustomerFavoritesController', () => {
  let controller: CustomerFavoritesController;
  let service: CustomerFavoritesService;

  const mockReq = {
    user: {
      id: 'cust-uuid-1',
      email: 'customer@example.com',
      type: 'CUSTOMER',
    },
  };

  const mockCustomerPayload = {
    id: 'cust-uuid-1',
    customerId: 'cust-uuid-1',
    email: 'customer@example.com',
    fullName: 'Cliente Uno',
    type: 'CUSTOMER' as const,
  };

  const mockAdminPayload = {
    id: 'admin-uuid-1',
    email: 'admin@example.com',
    role: 'admin',
    type: 'ADMIN' as const,
  };

  const mockFavoriteResult = {
    favoriteId: 'fav-uuid-1',
    createdAt: '2026-08-25T20:00:00.000Z',
    product: {
      id: 'prod-uuid-1',
      commercialName: 'Tenis Deportivos Runner',
      imageUrl: '/uploads/products/front.webp',
      salePrice: '100.00',
      effectivePrice: '80.00',
      hasDiscount: true,
      inStock: true,
      availability: 'IN_STOCK',
    } as any,
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CustomerFavoritesController],
      providers: [
        {
          provide: CustomerFavoritesService,
          useValue: {
            findAll: jest.fn(),
            add: jest.fn(),
            remove: jest.fn(),
            clearAll: jest.fn(),
            isFavorite: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<CustomerFavoritesController>(
      CustomerFavoritesController,
    );
    service = module.get<CustomerFavoritesService>(CustomerFavoritesService);
  });

  it('debe estar definido', () => {
    expect(controller).toBeDefined();
  });

  describe('getMyFavorites()', () => {
    it('debe solicitar la lista paginada de favoritos pasando el customerId del JWT', async () => {
      const paginatedMock = {
        items: [mockFavoriteResult],
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      };
      jest.spyOn(service, 'findAll').mockResolvedValue(paginatedMock);

      const res = await controller.getMyFavorites(mockReq, {
        page: 1,
        limit: 10,
      });

      expect(service.findAll).toHaveBeenCalledWith('cust-uuid-1', {
        page: 1,
        limit: 10,
      });
      expect(res.success).toBe(true);
      expect(res.data.items.length).toBe(1);
    });

    it('BE-FIX-FAV-05: debe ignorar customerId en query params si el usuario no es admin y forzar el authId', async () => {
      const paginatedMock = {
        items: [],
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 1,
      };
      jest.spyOn(service, 'findAll').mockResolvedValue(paginatedMock);

      await controller.getMyFavorites(
        mockReq,
        {
          page: 1,
          limit: 10,
          customerId: 'cust-uuid-VICTIM',
        },
        mockCustomerPayload,
      );

      // No debe consultar a la víctima, sino al cliente autenticado
      expect(service.findAll).toHaveBeenCalledWith(
        'cust-uuid-1',
        expect.objectContaining({ page: 1, limit: 10 }),
      );
    });

    it('BE-FIX-FAV-05: debe permitir customerId en query params únicamente si el llamador posee rol admin', async () => {
      const paginatedMock = {
        items: [],
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 1,
      };
      jest.spyOn(service, 'findAll').mockResolvedValue(paginatedMock);

      await controller.getMyFavorites(
        { user: mockAdminPayload },
        {
          page: 1,
          limit: 10,
          customerId: 'cust-uuid-TARGET',
        },
        mockAdminPayload as any,
      );

      expect(service.findAll).toHaveBeenCalledWith('cust-uuid-TARGET', {
        page: 1,
        limit: 10,
        customerId: 'cust-uuid-TARGET',
      });
    });

    it('BE-FIX-FAV-05: debe lanzar UnauthorizedException si no existe identidad de cliente en el token', async () => {
      await expect(
        controller.getMyFavorites({} as any, { page: 1, limit: 10 }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('addFavorite()', () => {
    it('debe agregar a favoritos usando req.user.id del JWT', async () => {
      jest.spyOn(service, 'add').mockResolvedValue(mockFavoriteResult);

      const res = await controller.addFavorite(mockReq, {
        productId: 'prod-uuid-1',
      });

      expect(service.add).toHaveBeenCalledWith('cust-uuid-1', 'prod-uuid-1');
      expect(res.success).toBe(true);
      expect(res.data.favoriteId).toBe('fav-uuid-1');
    });

    it('BE-FIX-FAV-05: debe ignorar customerId inyectado en el body por un cliente y forzar su propia identidad', async () => {
      jest.spyOn(service, 'add').mockResolvedValue(mockFavoriteResult);

      await controller.addFavorite(
        mockReq,
        {
          productId: 'prod-uuid-1',
          customerId: 'cust-uuid-VICTIM',
        },
        mockCustomerPayload,
      );

      // Debe asignar el favorito al cliente autenticado, no a la víctima
      expect(service.add).toHaveBeenCalledWith('cust-uuid-1', 'prod-uuid-1');
    });
  });

  describe('checkIsFavoriteStatus()', () => {
    it('debe retornar el estado de favorito del producto para el cliente autenticado', async () => {
      jest.spyOn(service, 'isFavorite').mockResolvedValue({
        productId: 'prod-uuid-1',
        isFavorite: true,
      });

      const res = await controller.checkIsFavoriteStatus(
        mockReq,
        'prod-uuid-1',
      );

      expect(service.isFavorite).toHaveBeenCalledWith(
        'cust-uuid-1',
        'prod-uuid-1',
      );
      expect(res.success).toBe(true);
      expect(res.data.isFavorite).toBe(true);
    });
  });

  describe('removeFavorite()', () => {
    it('debe eliminar el favorito pasando customerId y el identificador (productId o favoriteId)', async () => {
      jest.spyOn(service, 'remove').mockResolvedValue({
        success: true,
        message: 'Producto eliminado de favoritos correctamente',
      });

      const res = await controller.removeFavorite(mockReq, 'prod-uuid-1');

      expect(service.remove).toHaveBeenCalledWith('cust-uuid-1', 'prod-uuid-1');
      expect(res.success).toBe(true);
    });

    it('BE-FIX-FAV-05: debe validar propiedad delegando en el servicio con el customerId autenticado', async () => {
      jest.spyOn(service, 'remove').mockResolvedValue({
        success: true,
        message: 'Producto eliminado de favoritos correctamente',
      });

      // Cliente 1 intenta eliminar el favorito fav-uuid-999
      await controller.removeFavorite(
        mockReq,
        'fav-uuid-999',
        mockCustomerPayload,
      );

      expect(service.remove).toHaveBeenCalledWith(
        'cust-uuid-1',
        'fav-uuid-999',
      );
    });
  });

  describe('clearAllFavorites()', () => {
    it('debe vaciar todos los favoritos y retornar el contador de elementos eliminados', async () => {
      jest.spyOn(service, 'clearAll').mockResolvedValue({
        deletedCount: 4,
        message: 'Todos los favoritos han sido eliminados correctamente',
      });

      const res = await controller.clearAllFavorites(mockReq);

      expect(service.clearAll).toHaveBeenCalledWith('cust-uuid-1');
      expect(res.success).toBe(true);
      expect(res.data.deletedCount).toBe(4);
    });
  });

  describe('getProductFavoritesCount()', () => {
    it('BE-FIX-FAV-13: debe retornar el total consistente de favoritos para un producto', async () => {
      (service as any).getProductFavoritesCount = jest
        .fn()
        .mockResolvedValue(18);

      const res = await controller.getProductFavoritesCount('prod-uuid-1');

      expect((service as any).getProductFavoritesCount).toHaveBeenCalledWith(
        'prod-uuid-1',
      );
      expect(res.success).toBe(true);
      expect(res.data).toEqual({
        productId: 'prod-uuid-1',
        favoritesCount: 18,
      });
    });
  });
});
