import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository, DataSource, In } from 'typeorm';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { CustomerFavoritesService } from './customer-favorites.service';
import { CustomerFavorite } from './entities/customer-favorite.entity';
import { Product } from '../products/entities/product.entity';
import { ProductStatus } from '../products/enums/product-status.enum';
import { InventoryStatus } from '../inventory/enums/inventory-status.enum';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import { PublicProductResponseDto } from '../products/dto/public-product-response.dto';
import {
  FavoriteProductSummaryDto,
  FavoriteResponseDto,
} from './dto/favorite-response.dto';
import { FavoritesAvailabilityCacheService } from './services/favorites-availability-cache.service';
import { FavoritesInventoryEventListener } from './listeners/favorites-inventory-event.listener';
import { InventoryEventsPublisherService } from '../inventory/services/inventory-events-publisher.service';
import { InventoryAvailabilityUpdatedEvent } from '../inventory/events/inventory-availability-updated.event';
import { FavoriteCursorUtil } from './utils/favorite-cursor.util';

describe('CustomerFavoritesService', () => {
  let service: CustomerFavoritesService;
  let favoriteRepository: Repository<CustomerFavorite>;
  let productRepository: Repository<Product>;
  let mockDataSource: Partial<DataSource>;
  let mockDetailsRepository: any;

  const mockProduct: Product = {
    id: 'prod-uuid-1',
    commercialName: 'Tenis Deportivos Runner',
    description: 'Tenis ligeros para correr',
    salePrice: 100,
    discount: 20,
    discountStartsAt: null,
    discountEndsAt: null,
    status: ProductStatus.ACTIVE,
    isPublished: true,
    publishedAt: new Date(),
    inventoryId: 'inv-uuid-1',
    inventory: {
      id: 'inv-uuid-1',
      status: InventoryStatus.ACTIVE,
      available: 10,
      stock: 10,
      details: [
        {
          id: 'det-1',
          sku: 'SKU-RUN-42',
          size: '42',
          color: '#000000',
          stock: 10,
          minStock: 2,
        },
      ],
      category: { id: 'cat-1', name: 'Calzado' },
    } as any,
    images: [
      {
        id: 'img-1',
        productId: 'prod-uuid-1',
        imageUrl: '/uploads/products/front.webp',
        sortOrder: 0,
        createdAt: new Date(),
      },
    ] as any,
    tags: [],
    variantConfigs: [
      {
        id: 'var-cfg-1',
        productId: 'prod-uuid-1',
        inventoryDetailId: 'det-1',
        minStock: 2,
        inventoryDetail: {
          id: 'det-1',
          sku: 'SKU-RUN-42',
          size: '42',
          color: '#000000',
          stock: 10,
          minStock: 2,
        },
      } as any,
    ],
    createdById: null,
    createdBy: null,
    updatedById: null,
    updatedBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    favorites: [],
    isActive: true,
    productId: 'prod-uuid-1',
  };

  const mockFavorite: CustomerFavorite = {
    id: 'fav-uuid-1',
    customerId: 'cust-uuid-1',
    productId: 'prod-uuid-1',
    customer: {} as any,
    product: mockProduct,
    createdAt: new Date('2026-08-25T20:00:00.000Z'),
  };

  beforeEach(async () => {
    mockDetailsRepository = {
      find: jest.fn().mockResolvedValue([]),
    };

    mockDataSource = {
      query: jest.fn().mockResolvedValue([]),
      getRepository: jest.fn().mockImplementation((entity) => {
        if (entity === InventoryDetail) {
          return mockDetailsRepository;
        }
        return {};
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomerFavoritesService,
        {
          provide: getRepositoryToken(CustomerFavorite),
          useValue: {
            findAndCount: jest.fn(),
            findOne: jest.fn(),
            find: jest.fn(),
            create: jest.fn(),
            save: jest.fn(),
            remove: jest.fn(),
            delete: jest.fn(),
            count: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(Product),
          useValue: {
            findOne: jest.fn(),
          },
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    service = module.get<CustomerFavoritesService>(CustomerFavoritesService);
    favoriteRepository = module.get<Repository<CustomerFavorite>>(
      getRepositoryToken(CustomerFavorite),
    );
    productRepository = module.get<Repository<Product>>(
      getRepositoryToken(Product),
    );
  });

  it('debe estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('add()', () => {
    it('debe agregar un producto a favoritos exitosamente (201) cargando inventory.details', async () => {
      jest.spyOn(productRepository, 'findOne').mockResolvedValue(mockProduct);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(null);
      jest.spyOn(favoriteRepository, 'create').mockReturnValue(mockFavorite);
      jest.spyOn(favoriteRepository, 'save').mockResolvedValue(mockFavorite);

      const result = await service.add('cust-uuid-1', 'prod-uuid-1');

      expect(result).toBeDefined();
      expect(result.favoriteId).toBe('fav-uuid-1');
      expect(result.product.commercialName).toBe('Tenis Deportivos Runner');
      expect(result.product.effectivePrice).toBe('80.00');
      expect(result.product.stockTotal).toBe(10);
      expect(result.product.inStock).toBe(true);
      expect(result.product.availability).toBe('IN_STOCK');

      expect(productRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'prod-uuid-1' },
        relations: CustomerFavoritesService.FAVORITE_PRODUCT_RELATIONS,
      });
      expect(favoriteRepository.create).toHaveBeenCalledWith({
        customerId: 'cust-uuid-1',
        productId: 'prod-uuid-1',
      });
      expect(favoriteRepository.save).toHaveBeenCalledWith(mockFavorite);
    });

    it('BE-FIX-FAV-02: debe proyectar correctamente el stock para un producto simple (sin variantConfigs)', async () => {
      const simpleProduct: Product = {
        ...mockProduct,
        id: 'prod-simple-1',
        commercialName: 'Gorra Clásica Simple',
        inventory: {
          id: 'inv-s-1',
          status: InventoryStatus.ACTIVE,
          stock: 25,
          details: [
            {
              id: 'det-s-1',
              sku: 'SKU-CAP-BLK',
              size: 'U',
              color: '#000000',
              stock: 25,
              minStock: 5,
            },
          ],
        } as any,
        variantConfigs: [],
      };

      const simpleFavorite = {
        ...mockFavorite,
        productId: 'prod-simple-1',
        product: simpleProduct,
      };

      jest.spyOn(productRepository, 'findOne').mockResolvedValue(simpleProduct);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(null);
      jest.spyOn(favoriteRepository, 'create').mockReturnValue(simpleFavorite);
      jest.spyOn(favoriteRepository, 'save').mockResolvedValue(simpleFavorite);

      const result = await service.add('cust-uuid-1', 'prod-simple-1');

      expect(result.product.stockTotal).toBe(25);
      expect(result.product.inStock).toBe(true);
      expect(result.product.availability).toBe('IN_STOCK');
      expect(result.product.variants.length).toBe(1);
      expect(result.product.variants[0].stock).toBe(25);
      expect(result.product.variants[0].id).toBe('det-s-1');
    });

    it('BE-FIX-FAV-02: debe proyectar y consolidar existencias para un producto multi-variante y multi-sucursal', async () => {
      const multiBranchProduct: Product = {
        ...mockProduct,
        id: 'prod-multi-1',
        commercialName: 'Pantalón Chino Multi',
        inventory: {
          id: 'inv-m-1',
          status: InventoryStatus.ACTIVE,
          stock: 14,
          details: [
            {
              id: 'det-30-b1',
              branchId: 'branch-1',
              sku: 'SKU-30-B1',
              size: '30',
              color: '#112233',
              stock: 4,
              minStock: 2,
            },
            {
              id: 'det-30-b2',
              branchId: 'branch-2',
              sku: 'SKU-30-B2',
              size: '30',
              color: '#112233',
              stock: 3,
              minStock: 2,
            },
            {
              id: 'det-32',
              sku: 'SKU-32',
              size: '32',
              color: '#112233',
              stock: 7,
              minStock: 2,
            },
          ],
        } as any,
        variantConfigs: [
          {
            id: 'vc-1',
            productId: 'prod-multi-1',
            inventoryDetailId: 'det-30-b1',
            minStock: 2,
          } as any,
          {
            id: 'vc-2',
            productId: 'prod-multi-1',
            inventoryDetailId: 'det-30-b2',
            minStock: 2,
          } as any,
          {
            id: 'vc-3',
            productId: 'prod-multi-1',
            inventoryDetailId: 'det-32',
            minStock: 2,
          } as any,
        ],
      };

      const multiFavorite = {
        ...mockFavorite,
        productId: 'prod-multi-1',
        product: multiBranchProduct,
      };

      jest
        .spyOn(productRepository, 'findOne')
        .mockResolvedValue(multiBranchProduct);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(null);
      jest.spyOn(favoriteRepository, 'create').mockReturnValue(multiFavorite);
      jest.spyOn(favoriteRepository, 'save').mockResolvedValue(multiFavorite);

      const result = await service.add('cust-uuid-1', 'prod-multi-1');

      // Talla 30 en 2 sucursales (4 + 3 = 7) y Talla 32 (7) -> Total: 14, 2 variantes consolidadas
      expect(result.product.stockTotal).toBe(14);
      expect(result.product.variants.length).toBe(2);
      expect(result.product.inStock).toBe(true);
      expect(result.product.availability).toBe('IN_STOCK');
    });

    it('BE-FIX-FAV-02: Agregar y luego consultar un favorito debe devolver igual disponibilidad y stock (Criterio de Aceptación)', async () => {
      // 1. Simular POST add()
      jest.spyOn(productRepository, 'findOne').mockResolvedValue(mockProduct);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(null);
      jest.spyOn(favoriteRepository, 'create').mockReturnValue(mockFavorite);
      jest.spyOn(favoriteRepository, 'save').mockResolvedValue(mockFavorite);

      const postResult = await service.add('cust-uuid-1', 'prod-uuid-1');

      // 2. Simular GET findAll() inmediatamente posterior
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[mockFavorite], 1]);

      const getResult = await service.findAll('cust-uuid-1');

      // 3. Verificación de paridad estricta entre la respuesta de alta y la de consulta
      expect(getResult.items.length).toBe(1);
      const getProduct = getResult.items[0].product;
      const postProduct = postResult.product;

      expect(postProduct.stockTotal).toBe(getProduct.stockTotal);
      expect(postProduct.inStock).toBe(getProduct.inStock);
      expect(postProduct.availability).toBe(getProduct.availability);
      expect(postProduct.effectivePrice).toBe(getProduct.effectivePrice);
      expect(postProduct.variants).toEqual(getProduct.variants);
      expect(postProduct.availableSizes).toEqual(getProduct.availableSizes);
    });

    it('BE-FIX-FAV-02: debe reflejar OUT_OF_STOCK en POST add() si el stock del producto es 0', async () => {
      const outOfStockProduct: Product = {
        ...mockProduct,
        inventory: {
          id: 'inv-uuid-1',
          status: InventoryStatus.ACTIVE,
          stock: 0,
          details: [
            {
              id: 'det-1',
              sku: 'SKU-RUN-42',
              size: '42',
              color: '#000000',
              stock: 0,
              minStock: 2,
            },
          ],
        } as any,
      };

      const outOfStockFav = { ...mockFavorite, product: outOfStockProduct };
      jest
        .spyOn(productRepository, 'findOne')
        .mockResolvedValue(outOfStockProduct);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(null);
      jest.spyOn(favoriteRepository, 'create').mockReturnValue(outOfStockFav);
      jest.spyOn(favoriteRepository, 'save').mockResolvedValue(outOfStockFav);

      const result = await service.add('cust-uuid-1', 'prod-uuid-1');

      expect(result.product.stockTotal).toBe(0);
      expect(result.product.inStock).toBe(false);
      expect(result.product.availability).toBe('OUT_OF_STOCK');
    });

    it('BE-FIX-FAV-02: debe reflejar LOW_STOCK en POST add() si el stock es menor o igual al mínimo', async () => {
      const lowStockProduct: Product = {
        ...mockProduct,
        inventory: {
          id: 'inv-uuid-1',
          status: InventoryStatus.ACTIVE,
          stock: 2,
          details: [
            {
              id: 'det-1',
              sku: 'SKU-RUN-42',
              size: '42',
              color: '#000000',
              stock: 2,
              minStock: 5,
            },
          ],
        } as any,
        variantConfigs: [
          {
            id: 'var-cfg-1',
            productId: 'prod-uuid-1',
            inventoryDetailId: 'det-1',
            minStock: 5,
          } as any,
        ],
      };

      const lowStockFav = { ...mockFavorite, product: lowStockProduct };
      jest
        .spyOn(productRepository, 'findOne')
        .mockResolvedValue(lowStockProduct);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(null);
      jest.spyOn(favoriteRepository, 'create').mockReturnValue(lowStockFav);
      jest.spyOn(favoriteRepository, 'save').mockResolvedValue(lowStockFav);

      const result = await service.add('cust-uuid-1', 'prod-uuid-1');

      expect(result.product.stockTotal).toBe(2);
      expect(result.product.inStock).toBe(true);
      expect(result.product.availability).toBe('LOW_STOCK');
    });

    it('BE-FIX-FAV-02: debe descontar reservas activas inmediatamente en la respuesta de POST add()', async () => {
      // Simular 3 unidades activas reservadas para det-1
      (mockDataSource.query as jest.Mock).mockResolvedValue([
        { inventory_detail_id: 'det-1', reserved_qty: 3 },
      ]);

      jest.spyOn(productRepository, 'findOne').mockResolvedValue(mockProduct);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(null);
      jest.spyOn(favoriteRepository, 'create').mockReturnValue(mockFavorite);
      jest.spyOn(favoriteRepository, 'save').mockResolvedValue(mockFavorite);

      const result = await service.add('cust-uuid-1', 'prod-uuid-1');

      // Físico 10 - Reservado 3 = Neto 7
      expect(result.product.stockTotal).toBe(7);
      expect(result.product.variants[0].stock).toBe(7);
      expect(result.product.inStock).toBe(true);
      expect(result.product.availability).toBe('IN_STOCK');
    });

    it('BE-FIX-FAV-02: debe cargar detalles de inventario mediante ensureProductInventoryDetailsLoaded si no vinieron precargados', async () => {
      const productWithoutLoadedDetails: Product = {
        ...mockProduct,
        inventory: {
          id: 'inv-uuid-1',
          status: InventoryStatus.ACTIVE,
          stock: 0,
          details: undefined, // Simula relación no precargada
        } as any,
        variantConfigs: [],
      };

      mockDetailsRepository.find.mockResolvedValue([
        {
          id: 'det-fallback-1',
          inventoryId: 'inv-uuid-1',
          sku: 'SKU-FALLBACK',
          size: 'M',
          color: '#FFFFFF',
          stock: 12,
          minStock: 2,
        },
      ]);

      jest
        .spyOn(productRepository, 'findOne')
        .mockResolvedValue(productWithoutLoadedDetails);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(null);
      jest.spyOn(favoriteRepository, 'create').mockReturnValue(mockFavorite);
      jest.spyOn(favoriteRepository, 'save').mockResolvedValue(mockFavorite);

      const result = await service.add('cust-uuid-1', 'prod-uuid-1');

      expect(mockDetailsRepository.find).toHaveBeenCalledWith({
        where: { inventoryId: 'inv-uuid-1' },
      });
      expect(result.product.stockTotal).toBe(12);
      expect(result.product.inStock).toBe(true);
      expect(result.product.availability).toBe('IN_STOCK');
    });

    it('debe lanzar NotFoundException si el producto no existe', async () => {
      jest.spyOn(productRepository, 'findOne').mockResolvedValue(null);

      await expect(
        service.add('cust-uuid-1', 'prod-inexistente'),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe lanzar NotFoundException si el producto se encuentra en soft-delete', async () => {
      const deletedProduct = {
        ...mockProduct,
        deletedAt: new Date(),
      };
      jest
        .spyOn(productRepository, 'findOne')
        .mockResolvedValue(deletedProduct as any);

      await expect(service.add('cust-uuid-1', 'prod-uuid-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('BE-FIX-FAV-06: debe ser idempotente y retornar el favorito existente con su fecha original si el producto ya era favorito', async () => {
      jest.spyOn(productRepository, 'findOne').mockResolvedValue(mockProduct);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(mockFavorite);

      const result = await service.add('cust-uuid-1', 'prod-uuid-1');

      expect(result.favoriteId).toBe('fav-uuid-1');
      expect(result.createdAt).toBe('2026-08-25T20:00:00.000Z');
      expect(result.product.id).toBe('prod-uuid-1');
      expect(favoriteRepository.save).not.toHaveBeenCalled();
    });

    it('BE-FIX-FAV-06: debe manejar carreras concurrentes y doble clic (PostgreSQL 23505) recuperando el registro existente de forma idempotente', async () => {
      jest.spyOn(productRepository, 'findOne').mockResolvedValue(mockProduct);
      let findCount = 0;
      jest.spyOn(favoriteRepository, 'findOne').mockImplementation(async () => {
        findCount++;
        // Primer findOne (antes de insertar) no encuentra nada
        if (findCount === 1) return null;
        // Segundo findOne (tras carrera 23505) recupera el registro insertado concurrentemente
        return mockFavorite;
      });
      jest.spyOn(favoriteRepository, 'create').mockReturnValue(mockFavorite);
      jest
        .spyOn(favoriteRepository, 'save')
        .mockRejectedValue({ code: '23505' });

      const result = await service.add('cust-uuid-1', 'prod-uuid-1');

      expect(result.favoriteId).toBe('fav-uuid-1');
      expect(result.createdAt).toBe('2026-08-25T20:00:00.000Z');
      expect(result.product.id).toBe('prod-uuid-1');
    });
  });

  describe('findAll()', () => {
    it('debe listar los favoritos paginados para un customerId específico cargando product.inventory.details', async () => {
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[mockFavorite], 1]);

      const result = await service.findAll('cust-uuid-1', {
        page: 1,
        limit: 10,
      });

      expect(favoriteRepository.findAndCount).toHaveBeenCalledWith({
        where: { customerId: 'cust-uuid-1' },
        relations: [
          'product',
          'product.images',
          'product.tags',
          'product.inventory',
          'product.inventory.details',
          'product.inventory.category',
          'product.variantConfigs',
          'product.variantConfigs.inventoryDetail',
        ],
        order: { createdAt: 'DESC', id: 'ASC' },
        skip: 0,
        take: 10,
      });

      expect(result.total).toBe(1);
      expect(result.items.length).toBe(1);
      expect(result.items[0].product.id).toBe('prod-uuid-1');
      expect(result.items[0].product.hasDiscount).toBe(true);
      expect(result.items[0].product.inStock).toBe(true);
      expect(result.items[0].product.availability).toBe('IN_STOCK');
      expect(result.items[0].product.stockTotal).toBe(10);
    });

    it('BE-FIX-FAV-01: un producto favorito con stock positivo en inventory_details deja de mostrarse como OUT_OF_STOCK aunque inventory.stock sea 0', async () => {
      const productWithZeroHeaderStock: Product = {
        ...mockProduct,
        inventory: {
          id: 'inv-uuid-1',
          status: InventoryStatus.ACTIVE,
          stock: 0,
          available: 0,
          details: [
            {
              id: 'det-1',
              sku: 'SKU-RUN-42',
              size: '42',
              color: '#000000',
              stock: 15,
              minStock: 2,
            },
          ],
        } as any,
      };

      const fav = { ...mockFavorite, product: productWithZeroHeaderStock };
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[fav], 1]);

      const result = await service.findAll('cust-uuid-1');

      expect(result.items[0].product.stockTotal).toBe(15);
      expect(result.items[0].product.inStock).toBe(true);
      expect(result.items[0].product.availability).toBe('IN_STOCK');
      expect(result.items[0].product.variants.length).toBe(1);
      expect(result.items[0].product.variants[0].stock).toBe(15);
    });

    it('BE-FIX-FAV-01: debe consolidar y deduplicar variantes cuando un producto tiene existencias en múltiples sucursales', async () => {
      const productMultiBranch: Product = {
        ...mockProduct,
        inventory: {
          id: 'inv-uuid-1',
          status: InventoryStatus.ACTIVE,
          stock: 8,
          details: [
            {
              id: 'det-branch-1',
              branchId: 'branch-1',
              sku: 'SKU-RUN-42-B1',
              size: '42',
              color: '#000000',
              stock: 5,
              minStock: 2,
            },
            {
              id: 'det-branch-2',
              branchId: 'branch-2',
              sku: 'SKU-RUN-42-B2',
              size: '42',
              color: '#000000',
              stock: 3,
              minStock: 2,
            },
          ],
        } as any,
        variantConfigs: [
          {
            id: 'var-cfg-b1',
            productId: 'prod-uuid-1',
            inventoryDetailId: 'det-branch-1',
            minStock: 2,
          } as any,
          {
            id: 'var-cfg-b2',
            productId: 'prod-uuid-1',
            inventoryDetailId: 'det-branch-2',
            minStock: 2,
          } as any,
        ],
      };

      const fav = { ...mockFavorite, product: productMultiBranch };
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[fav], 1]);

      const result = await service.findAll('cust-uuid-1');

      // Las 2 sucursales con la misma talla y color se consolidan en 1 variante pública
      expect(result.items[0].product.variants.length).toBe(1);
      expect(result.items[0].product.variants[0].stock).toBe(8);
      expect(result.items[0].product.stockTotal).toBe(8);
      expect(result.items[0].product.inStock).toBe(true);
      expect(result.items[0].product.availability).toBe('IN_STOCK');
    });

    it('BE-FIX-FAV-01: debe reflejar LOW_STOCK cuando el stock es menor o igual al stock mínimo configurado', async () => {
      const productLowStock: Product = {
        ...mockProduct,
        inventory: {
          id: 'inv-uuid-1',
          status: InventoryStatus.ACTIVE,
          stock: 2,
          details: [
            {
              id: 'det-1',
              sku: 'SKU-RUN-42',
              size: '42',
              color: '#000000',
              stock: 2,
              minStock: 5,
            },
          ],
        } as any,
        variantConfigs: [
          {
            id: 'var-cfg-1',
            productId: 'prod-uuid-1',
            inventoryDetailId: 'det-1',
            minStock: 5,
          } as any,
        ],
      };

      const fav = { ...mockFavorite, product: productLowStock };
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[fav], 1]);

      const result = await service.findAll('cust-uuid-1');

      expect(result.items[0].product.stockTotal).toBe(2);
      expect(result.items[0].product.inStock).toBe(true);
      expect(result.items[0].product.availability).toBe('LOW_STOCK');
      expect(result.items[0].product.variants[0].stockStatus).toBe('LOW_STOCK');
    });

    it('BE-FIX-FAV-01: debe reflejar OUT_OF_STOCK cuando el stock es 0', async () => {
      const productOutOfStock: Product = {
        ...mockProduct,
        inventory: {
          id: 'inv-uuid-1',
          status: InventoryStatus.ACTIVE,
          stock: 0,
          details: [
            {
              id: 'det-1',
              sku: 'SKU-RUN-42',
              size: '42',
              color: '#000000',
              stock: 0,
              minStock: 2,
            },
          ],
        } as any,
      };

      const fav = { ...mockFavorite, product: productOutOfStock };
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[fav], 1]);

      const result = await service.findAll('cust-uuid-1');

      expect(result.items[0].product.stockTotal).toBe(0);
      expect(result.items[0].product.inStock).toBe(false);
      expect(result.items[0].product.availability).toBe('OUT_OF_STOCK');
    });

    it('BE-FIX-FAV-01: debe descontar reservas activas proyectando el stock neto disponible', async () => {
      // Simular que existen 4 unidades reservadas para det-1
      (mockDataSource.query as jest.Mock).mockResolvedValue([
        { inventory_detail_id: 'det-1', reserved_qty: 4 },
      ]);

      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[mockFavorite], 1]);

      const result = await service.findAll('cust-uuid-1');

      // Stock físico = 10, reserva activa = 4 -> Stock neto = 6
      expect(result.items[0].product.stockTotal).toBe(6);
      expect(result.items[0].product.variants[0].stock).toBe(6);
      expect(result.items[0].product.inStock).toBe(true);
      expect(result.items[0].product.availability).toBe('IN_STOCK');
    });

    it('debe filtrar de forma segura favoritos cuyo producto haya sido eliminado (soft delete)', async () => {
      const deletedFav = { ...mockFavorite, product: null } as any;
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[deletedFav], 1]);

      const result = await service.findAll('cust-uuid-1', {
        page: 1,
        limit: 10,
      });

      expect(result.items.length).toBe(0);
      expect(result.total).toBe(1);
    });
  });

  describe('remove()', () => {
    it('debe eliminar un favorito individual por customerId y productId', async () => {
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(mockFavorite);
      jest.spyOn(favoriteRepository, 'remove').mockResolvedValue(mockFavorite);

      const result = await service.remove('cust-uuid-1', 'prod-uuid-1');

      expect(result.success).toBe(true);
      expect(favoriteRepository.remove).toHaveBeenCalledWith(mockFavorite);
    });

    it('debe lanzar NotFoundException (FAVORITE_NOT_FOUND) si el favorito no existe', async () => {
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(null);

      await expect(
        service.remove('cust-uuid-1', 'prod-inexistente'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('clearAll()', () => {
    it('debe realizar la eliminación masiva por SQL del cliente autenticado', async () => {
      jest
        .spyOn(favoriteRepository, 'delete')
        .mockResolvedValue({ affected: 3, raw: [] });

      const result = await service.clearAll('cust-uuid-1');

      expect(result.deletedCount).toBe(3);
      expect(favoriteRepository.delete).toHaveBeenCalledWith({
        customerId: 'cust-uuid-1',
      });
    });

    it('debe ser idempotente y retornar deletedCount 0 si la lista estaba vacía', async () => {
      jest
        .spyOn(favoriteRepository, 'delete')
        .mockResolvedValue({ affected: 0, raw: [] });

      const result = await service.clearAll('cust-uuid-1');

      expect(result.deletedCount).toBe(0);
    });
  });

  describe('isFavorite()', () => {
    it('debe retornar true si el producto es favorito', async () => {
      jest.spyOn(favoriteRepository, 'count').mockResolvedValue(1);

      const status = await service.isFavorite('cust-uuid-1', 'prod-uuid-1');

      expect(status.isFavorite).toBe(true);
      expect(status.productId).toBe('prod-uuid-1');
    });

    it('debe retornar false si el producto no es favorito', async () => {
      jest.spyOn(favoriteRepository, 'count').mockResolvedValue(0);

      const status = await service.isFavorite('cust-uuid-1', 'prod-uuid-2');

      expect(status.isFavorite).toBe(false);
    });
  });

  describe('findCustomerIdsByProduct()', () => {
    it('debe retornar lista de customerIds para un producto específico', async () => {
      jest
        .spyOn(favoriteRepository, 'find')
        .mockResolvedValue([
          { customerId: 'cust-1' } as any,
          { customerId: 'cust-2' } as any,
        ]);

      const result = await service.findCustomerIdsByProduct('prod-uuid-1');

      expect(result).toEqual(['cust-1', 'cust-2']);
      expect(favoriteRepository.find).toHaveBeenCalledWith({
        where: { productId: 'prod-uuid-1' },
        select: ['customerId'],
      });
    });
  });

  describe('BE-FIX-FAV-03: Unificación de Mapper de Producto Favorito y Catálogo', () => {
    it('debe garantizar paridad de disponibilidad entre PublicProductResponseDto y FavoriteProductSummaryDto para todos los estados (IN_STOCK, LOW_STOCK, OUT_OF_STOCK)', () => {
      // 1. Caso IN_STOCK
      const productInStock = {
        ...mockProduct,
        id: 'prod-in-stock',
        isPublished: true,
        inventory: {
          id: 'inv-1',
          stock: 20,
          details: [{ id: 'det-1', stock: 20, minStock: 5 }],
        },
      } as any as Product;
      const publicInStock = PublicProductResponseDto.fromEntity(
        productInStock,
        100,
        true,
      );
      const favInStock = FavoriteProductSummaryDto.fromPublicDto(publicInStock);

      expect(publicInStock.availability).toBe('IN_STOCK');
      expect(favInStock.availability).toBe('IN_STOCK');
      expect(favInStock.inStock).toBe(true);
      expect(favInStock.stockTotal).toBe(20);

      // 2. Caso LOW_STOCK
      const productLowStock = {
        ...mockProduct,
        id: 'prod-low-stock',
        isPublished: true,
        inventory: {
          id: 'inv-2',
          stock: 3,
          details: [{ id: 'det-2', stock: 3, minStock: 5 }],
        },
      } as any as Product;
      const publicLowStock = PublicProductResponseDto.fromEntity(
        productLowStock,
        100,
        true,
      );
      const favLowStock =
        FavoriteProductSummaryDto.fromPublicDto(publicLowStock);

      expect(publicLowStock.availability).toBe('LOW_STOCK');
      expect(favLowStock.availability).toBe('LOW_STOCK');
      expect(favLowStock.inStock).toBe(true);
      expect(favLowStock.stockTotal).toBe(3);

      // 3. Caso OUT_OF_STOCK
      const productOutOfStock = {
        ...mockProduct,
        id: 'prod-out-stock',
        isPublished: true,
        inventory: {
          id: 'inv-3',
          stock: 0,
          details: [{ id: 'det-3', stock: 0, minStock: 5 }],
        },
      } as any as Product;
      const publicOutOfStock = PublicProductResponseDto.fromEntity(
        productOutOfStock,
        100,
        false,
      );
      const favOutOfStock =
        FavoriteProductSummaryDto.fromPublicDto(publicOutOfStock);

      expect(publicOutOfStock.availability).toBe('OUT_OF_STOCK');
      expect(favOutOfStock.availability).toBe('OUT_OF_STOCK');
      expect(favOutOfStock.inStock).toBe(false);
      expect(favOutOfStock.stockTotal).toBe(0);
    });

    it('un producto no publicado no debe mutar a estado "UNAVAILABLE" ni contradecir el estado del catálogo', () => {
      const unpublishedProduct = {
        ...mockProduct,
        id: 'prod-unpublished',
        isPublished: false,
        inventory: {
          id: 'inv-4',
          stock: 15,
          details: [{ id: 'det-4', stock: 15, minStock: 5 }],
        },
      } as any as Product;

      const publicDto = PublicProductResponseDto.fromEntity(
        unpublishedProduct,
        50,
        true,
      );
      const favoriteDto = FavoriteProductSummaryDto.fromPublicDto(publicDto);

      expect(publicDto.availability).toBe('IN_STOCK');
      expect(favoriteDto.availability).toBe(publicDto.availability);
      expect(favoriteDto.availability).not.toBe('UNAVAILABLE');
      expect(favoriteDto.isPublished).toBe(false);
    });

    it('debe poblar consistentemente imageUrl y hasDiscount en ambos DTOs', () => {
      const productWithDiscount = {
        ...mockProduct,
        discount: 25,
        discountStartsAt: new Date(Date.now() - 10000),
        discountEndsAt: new Date(Date.now() + 10000),
        images: [
          { imageUrl: 'https://cdn.example.com/front.jpg', sortOrder: 0 },
        ],
      } as any as Product;

      const publicDto = PublicProductResponseDto.fromEntity(
        productWithDiscount,
        75,
        true,
      );
      const favoriteDto = FavoriteProductSummaryDto.fromPublicDto(publicDto);

      expect(publicDto.imageUrl).toBe('https://cdn.example.com/front.jpg');
      expect(publicDto.hasDiscount).toBe(true);
      expect(favoriteDto.imageUrl).toBe(publicDto.imageUrl);
      expect(favoriteDto.hasDiscount).toBe(publicDto.hasDiscount);
    });

    it('debe rechazar con Error cuando la relación ORM de inventario no fue incluida para evitar interpretar relaciones ausentes como stock cero', () => {
      const productWithoutRelation = {
        ...mockProduct,
        id: 'prod-no-relation',
        inventory: undefined,
        variantConfigs: undefined,
      } as any as Product;

      expect(() =>
        PublicProductResponseDto.fromEntity(productWithoutRelation, 50, true),
      ).toThrow(
        /No se puede determinar el inventario del producto "prod-no-relation": la relación de inventario no fue incluida/,
      );
    });
  });

  describe('BE-FIX-FAV-04: Hacer consulta de favoritos eficiente a escala', () => {
    it('debe aplicar paginación segura y límites acotados ante entradas inválidas o masivas', async () => {
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[mockFavorite], 1]);

      // Caso 1: Valores inválidos / negativos / ceros usan valores por defecto seguros (page: 1, limit: 10)
      await service.findAll('cust-uuid-1', { page: -2, limit: 0 });
      expect(favoriteRepository.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 10 }),
      );

      // Caso 2: Límite masivo (ej: 1000) se acota al máximo permitido (500)
      await service.findAll('cust-uuid-1', { page: 2, limit: 1000 });
      expect(favoriteRepository.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 500, take: 500 }),
      );
    });

    it('debe resolver detalles de inventario en un único lote agrupado (Zero N+1) cuando múltiples productos no los tienen precargados', async () => {
      const p1 = {
        ...mockProduct,
        id: 'p-batch-1',
        inventoryId: 'inv-1',
        inventory: null,
        variantConfigs: [],
      } as any as Product;
      const p2 = {
        ...mockProduct,
        id: 'p-batch-2',
        inventoryId: 'inv-2',
        inventory: null,
        variantConfigs: [],
      } as any as Product;
      const p3 = {
        ...mockProduct,
        id: 'p-batch-3',
        inventoryId: 'inv-3',
        inventory: null,
        variantConfigs: [],
      } as any as Product;

      const favs: CustomerFavorite[] = [
        { ...mockFavorite, id: 'f-1', productId: 'p-batch-1', product: p1 },
        { ...mockFavorite, id: 'f-2', productId: 'p-batch-2', product: p2 },
        { ...mockFavorite, id: 'f-3', productId: 'p-batch-3', product: p3 },
      ];

      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([favs, 3]);
      mockDetailsRepository.find.mockResolvedValue([
        { id: 'd-1', inventoryId: 'inv-1', stock: 10, minStock: 2 },
        { id: 'd-2', inventoryId: 'inv-2', stock: 15, minStock: 3 },
        { id: 'd-3', inventoryId: 'inv-3', stock: 20, minStock: 4 },
      ]);

      const result = await service.findAll('cust-uuid-1', {
        page: 1,
        limit: 10,
      });

      // Debe llamar a detailsRepo.find UNA SOLA VEZ con todos los IDs agrupados (WHERE inventoryId IN (...))
      expect(mockDetailsRepository.find).toHaveBeenCalledTimes(1);
      expect(mockDetailsRepository.find).toHaveBeenCalledWith({
        where: { inventoryId: In(['inv-1', 'inv-2', 'inv-3']) },
      });

      expect(result.items).toHaveLength(3);
      expect(result.items[0].product.stockTotal).toBe(10);
      expect(result.items[1].product.stockTotal).toBe(15);
      expect(result.items[2].product.stockTotal).toBe(20);
    });

    it('debe ejecutar la consulta de 500 favoritos sin multiplicación de SQL (O(1) queries)', async () => {
      const largeFavoriteList: CustomerFavorite[] = Array.from(
        { length: 500 },
        (_, i) => ({
          ...mockFavorite,
          id: `fav-uuid-${i}`,
          productId: `prod-uuid-${i}`,
          product: {
            ...mockProduct,
            id: `prod-uuid-${i}`,
            inventory: {
              id: `inv-uuid-${i}`,
              status: InventoryStatus.ACTIVE,
              stock: 10,
              details: [
                {
                  id: `det-uuid-${i}`,
                  sku: `SKU-${i}`,
                  size: 'M',
                  color: '#000000',
                  stock: 10,
                  minStock: 2,
                },
              ],
            } as any,
          } as any as Product,
        }),
      );

      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([largeFavoriteList, 500]);

      // Spy sobre dataSource.query para validar reservas en lote
      const querySpy = jest.spyOn(mockDataSource, 'query');

      const result = await service.findAll('cust-uuid-1', {
        page: 1,
        limit: 500,
      });

      expect(favoriteRepository.findAndCount).toHaveBeenCalledTimes(1);
      // Las reservas activas deben resolverse en una sola consulta por lote para los 500 detalles
      expect(querySpy).toHaveBeenCalledTimes(1);
      expect(result.items).toHaveLength(500);
      expect(result.total).toBe(500);
      expect(result.limit).toBe(500);
    });

    it('debe manejar lista vacía de favoritos de forma eficiente sin llamadas adicionales a base de datos', async () => {
      jest.spyOn(favoriteRepository, 'findAndCount').mockResolvedValue([[], 0]);
      mockDetailsRepository.find.mockClear();

      const result = await service.findAll('cust-uuid-1', {
        page: 1,
        limit: 10,
      });

      expect(result.items).toHaveLength(0);
      expect(result.total).toBe(0);
      expect(mockDetailsRepository.find).not.toHaveBeenCalled();
    });
  });

  describe('BE-FIX-FAV-05: Aplicar control de propiedad a favoritos y protección IDOR', () => {
    const customerA = 'cust-uuid-A';
    const customerB = 'cust-uuid-B';
    const productB = 'prod-uuid-B';
    const favoriteBId = 'fav-uuid-B';

    const favoriteOfCustomerB: CustomerFavorite = {
      id: favoriteBId,
      customerId: customerB,
      productId: productB,
      createdAt: new Date('2026-08-25T10:00:00.000Z'),
      customer: { id: customerB } as any,
      product: { ...mockProduct, id: productB } as any,
    };

    it('debe permitir a un cliente eliminar su propio favorito usando su favoriteId en lugar de productId', async () => {
      const ownFavoriteId = 'fav-uuid-own';
      const ownFavorite: CustomerFavorite = {
        ...mockFavorite,
        id: ownFavoriteId,
        customerId: customerA,
      };

      jest
        .spyOn(favoriteRepository, 'findOne')
        .mockImplementation(async (options: any) => {
          const clauses = options?.where as any[];
          const matches = clauses.some(
            (c) =>
              c.customerId === customerA &&
              (c.id === ownFavoriteId || c.productId === ownFavoriteId),
          );
          return matches ? ownFavorite : null;
        });
      jest.spyOn(favoriteRepository, 'remove').mockResolvedValue(ownFavorite);

      const result = await service.remove(customerA, ownFavoriteId);

      expect(result.success).toBe(true);
      expect(favoriteRepository.remove).toHaveBeenCalledWith(ownFavorite);
    });

    it('Cliente A NO debe poder eliminar un favorito exclusivo de Cliente B pasando el productId de B (retorna 404)', async () => {
      // En la base de datos solo existe el favorito de Cliente B
      jest
        .spyOn(favoriteRepository, 'findOne')
        .mockImplementation(async (options: any) => {
          const clauses = options?.where as any[];
          const row = favoriteOfCustomerB;
          const matches = clauses.some(
            (c) =>
              c.customerId === row.customerId &&
              (c.productId === row.productId || c.id === row.id),
          );
          return matches ? row : null;
        });
      const removeSpy = jest.spyOn(favoriteRepository, 'remove');

      await expect(service.remove(customerA, productB)).rejects.toThrow(
        NotFoundException,
      );
      expect(removeSpy).not.toHaveBeenCalled();
    });

    it('Cliente A NO debe poder eliminar un favorito de Cliente B adivinando o enumerando su favoriteId (retorna 404, prevención IDOR)', async () => {
      // Simular que el favorito existe en la BD pero pertenece exclusivamente a Cliente B
      jest
        .spyOn(favoriteRepository, 'findOne')
        .mockImplementation(async (options: any) => {
          const clauses = options?.where as any[];
          const row = favoriteOfCustomerB;
          const matches = clauses.some(
            (c) =>
              c.customerId === row.customerId &&
              (c.productId === row.productId || c.id === row.id),
          );
          return matches ? row : null;
        });
      const removeSpy = jest.spyOn(favoriteRepository, 'remove');

      await expect(service.remove(customerA, favoriteBId)).rejects.toThrow(
        NotFoundException,
      );
      expect(removeSpy).not.toHaveBeenCalled();
    });

    it('Cliente A no debe listar favoritos de Cliente B en findAll()', async () => {
      const findAndCountSpy = jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[mockFavorite], 1]);

      await service.findAll(customerA, { page: 1, limit: 10 });

      // Verificamos que TypeORM recibió estrictamente el customerId del Cliente A
      expect(findAndCountSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { customerId: customerA },
        }),
      );
    });

    it('Cliente A no debe vaciar los favoritos de Cliente B en clearAll()', async () => {
      const deleteSpy = jest
        .spyOn(favoriteRepository, 'delete')
        .mockResolvedValue({ affected: 2, raw: [] });

      const result = await service.clearAll(customerA);

      expect(result.deletedCount).toBe(2);
      expect(deleteSpy).toHaveBeenCalledWith({
        customerId: customerA,
      });
      // El borrado jamás debe tocar a Cliente B
      expect(deleteSpy).not.toHaveBeenCalledWith(
        expect.objectContaining({ customerId: customerB }),
      );
    });

    it('Cliente A consultando isFavorite para un producto exclusivo de Cliente B debe retornar false', async () => {
      jest
        .spyOn(favoriteRepository, 'count')
        .mockImplementation(async (options: any) => {
          if (
            options?.where?.customerId === customerB &&
            options?.where?.productId === productB
          ) {
            return 1;
          }
          return 0;
        });

      const resA = await service.isFavorite(customerA, productB);
      expect(resA.isFavorite).toBe(false);

      const resB = await service.isFavorite(customerB, productB);
      expect(resB.isFavorite).toBe(true);
    });

    it('Reintento de remove() tras eliminación previa debe arrojar 404 de manera consistente e idempotente', async () => {
      let isRemoved = false;
      jest.spyOn(favoriteRepository, 'findOne').mockImplementation(async () => {
        if (!isRemoved) {
          return mockFavorite;
        }
        return null;
      });
      jest.spyOn(favoriteRepository, 'remove').mockImplementation(async () => {
        isRemoved = true;
        return mockFavorite;
      });

      // Primer intento exitoso
      const firstTry = await service.remove(customerA, 'prod-uuid-1');
      expect(firstTry.success).toBe(true);

      // Segundo intento (reintento del mismo remove) -> 404
      await expect(service.remove(customerA, 'prod-uuid-1')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('BE-FIX-FAV-06: Impedir duplicados por cliente y producto y alta idempotente', () => {
    const customerId = 'cust-uuid-fav06';
    const productId = 'prod-uuid-fav06';

    const existingFavoriteRecord: CustomerFavorite = {
      id: 'fav-uuid-fav06-orig',
      customerId,
      productId,
      createdAt: new Date('2026-07-15T12:00:00.000Z'),
      customer: { id: customerId } as any,
      product: { ...mockProduct, id: productId } as any,
    };

    it('Doble clic secuencial debe retornar el favorito existente sin llamar a save()', async () => {
      jest.spyOn(productRepository, 'findOne').mockResolvedValue({
        ...mockProduct,
        id: productId,
      });
      jest
        .spyOn(favoriteRepository, 'findOne')
        .mockResolvedValue(existingFavoriteRecord);
      const saveSpy = jest.spyOn(favoriteRepository, 'save');

      // Primer clic
      const res1 = await service.add(customerId, productId);
      // Segundo clic (doble clic)
      const res2 = await service.add(customerId, productId);

      expect(res1.favoriteId).toBe('fav-uuid-fav06-orig');
      expect(res2.favoriteId).toBe('fav-uuid-fav06-orig');
      expect(res1.createdAt).toBe('2026-07-15T12:00:00.000Z');
      expect(res2.createdAt).toBe('2026-07-15T12:00:00.000Z');
      expect(saveSpy).not.toHaveBeenCalled();
    });

    it('Cubrir carreras desde dos dispositivos de un mismo usuario (concurrencia simultánea con error 23505)', async () => {
      jest.spyOn(productRepository, 'findOne').mockResolvedValue({
        ...mockProduct,
        id: productId,
      });

      // Dispositivo 1 logra insertar; Dispositivo 2 recibe 23505 y recupera el registro de Dispositivo 1
      let callCount = 0;
      jest.spyOn(favoriteRepository, 'findOne').mockImplementation(async () => {
        callCount++;
        // Al inicio ambos ven null
        if (callCount <= 2) return null;
        // Cuando el segundo dispositivo recupera tras el 23505
        return existingFavoriteRecord;
      });

      jest
        .spyOn(favoriteRepository, 'create')
        .mockReturnValue(existingFavoriteRecord);
      let saveAttempt = 0;
      jest.spyOn(favoriteRepository, 'save').mockImplementation(async () => {
        saveAttempt++;
        if (saveAttempt === 1) {
          return existingFavoriteRecord;
        }
        // Segundo intento concurrentemente choca con la restricción UQ_customer_favorite_customer_product
        const conflictErr: any = new Error(
          'duplicate key value violates unique constraint',
        );
        conflictErr.code = '23505';
        throw conflictErr;
      });

      // Simular dos peticiones exactamente concurrentes (dos dispositivos)
      const [device1Res, device2Res] = await Promise.all([
        service.add(customerId, productId),
        service.add(customerId, productId),
      ]);

      expect(device1Res.favoriteId).toBe('fav-uuid-fav06-orig');
      expect(device2Res.favoriteId).toBe('fav-uuid-fav06-orig');
      expect(device1Res.createdAt).toBe(device2Res.createdAt);
    });

    it('Mantener ordenación estable tras deduplicar conservando el registro más antiguo', async () => {
      // Al reintentar o reconfirmar el favorito, no debe mutar su fecha original de alta
      jest.spyOn(productRepository, 'findOne').mockResolvedValue({
        ...mockProduct,
        id: productId,
      });
      jest
        .spyOn(favoriteRepository, 'findOne')
        .mockResolvedValue(existingFavoriteRecord);

      const result = await service.add(customerId, productId);

      // La fecha se preserva intacta, evitando saltos de paginación o jitter en la grilla
      expect(result.createdAt).toBe('2026-07-15T12:00:00.000Z');
      expect(result.product.availability).toBe('IN_STOCK');
    });

    it('findAll() debe ordenar con tie-breaker determinista { createdAt: "DESC", id: "ASC" }', async () => {
      const findAndCountSpy = jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[existingFavoriteRecord], 1]);

      await service.findAll(customerId, { page: 1, limit: 10 });

      expect(findAndCountSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          order: { createdAt: 'DESC', id: 'ASC' },
        }),
      );
    });
  });

  describe('BE-FIX-FAV-08: Modelar disponibilidad por sucursal en favoritos', () => {
    const branchA = '11111111-1111-4111-a111-111111111111';
    const branchB = '22222222-2222-4222-a222-222222222222';

    const productOppositeInventories: Product = {
      ...mockProduct,
      id: 'prod-opp-branches',
      commercialName: 'Zapato Dual Branch',
      inventory: {
        id: 'inv-opp',
        status: InventoryStatus.ACTIVE,
        stock: 18,
        details: [
          // Variante 1 (Talla 40): 10 en Sucursal A, 0 en Sucursal B
          {
            id: 'det-var1-ba',
            branchId: branchA,
            sku: 'SKU-OPP-40-BA',
            size: '40',
            color: '#000000',
            stock: 10,
            minStock: 2,
          },
          {
            id: 'det-var1-bb',
            branchId: branchB,
            sku: 'SKU-OPP-40-BB',
            size: '40',
            color: '#000000',
            stock: 0,
            minStock: 2,
          },
          // Variante 2 (Talla 42): 0 en Sucursal A, 8 en Sucursal B
          {
            id: 'det-var2-ba',
            branchId: branchA,
            sku: 'SKU-OPP-42-BA',
            size: '42',
            color: '#000000',
            stock: 0,
            minStock: 2,
          },
          {
            id: 'det-var2-bb',
            branchId: branchB,
            sku: 'SKU-OPP-42-BB',
            size: '42',
            color: '#000000',
            stock: 8,
            minStock: 2,
          },
        ],
      } as any,
      variantConfigs: [
        {
          id: 'vc-var1-ba',
          productId: 'prod-opp-branches',
          inventoryDetailId: 'det-var1-ba',
          minStock: 2,
        } as any,
        {
          id: 'vc-var1-bb',
          productId: 'prod-opp-branches',
          inventoryDetailId: 'det-var1-bb',
          minStock: 2,
        } as any,
        {
          id: 'vc-var2-ba',
          productId: 'prod-opp-branches',
          inventoryDetailId: 'det-var2-ba',
          minStock: 2,
        } as any,
        {
          id: 'vc-var2-bb',
          productId: 'prod-opp-branches',
          inventoryDetailId: 'det-var2-bb',
          minStock: 2,
        } as any,
      ],
    };

    const favOpposite = {
      ...mockFavorite,
      id: 'fav-opp-1',
      productId: 'prod-opp-branches',
      product: productOppositeInventories,
    };

    it('debe reflejar existencias exclusivas de la sucursal seleccionada sin mezclar con otras sucursales', async () => {
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[favOpposite], 1]);

      const resultBranchA = await service.findAll('cust-uuid-1', {
        branchId: branchA,
      });

      expect(resultBranchA.items[0].product.selectedBranchId).toBe(branchA);
      // En Sucursal A solo hay 10 unidades (de la Talla 40), no las 18 globales
      expect(resultBranchA.items[0].product.stockTotal).toBe(10);
      expect(resultBranchA.items[0].product.inStock).toBe(true);
      expect(resultBranchA.items[0].product.availability).toBe('IN_STOCK');
      expect(resultBranchA.items[0].product.availableInOtherBranches).toBe(
        true,
      );
    });

    it('08. Cubrir dos sucursales con inventarios opuestos: Talla 40 en A, Talla 42 en B', async () => {
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[favOpposite], 1]);

      // 1. Consulta para Sucursal A
      const resA = await service.findAll('cust-uuid-1', { branchId: branchA });
      const productA = resA.items[0].product;
      const var1A = productA.variants.find((v) => v.size === '40')!;
      const var2A = productA.variants.find((v) => v.size === '42')!;

      expect(var1A.stock).toBe(10);
      expect(var1A.stockStatus).toBe('IN_STOCK');
      expect(var1A.availableInOtherBranches).toBe(false);

      expect(var2A.stock).toBe(0);
      expect(var2A.stockStatus).toBe('OUT_OF_STOCK');
      expect(var2A.availableInOtherBranches).toBe(true);

      // 2. Consulta para Sucursal B (Cambio de selector de sucursal)
      const resB = await service.findAll('cust-uuid-1', { branchId: branchB });
      const productB = resB.items[0].product;
      const var1B = productB.variants.find((v) => v.size === '40')!;
      const var2B = productB.variants.find((v) => v.size === '42')!;

      expect(var1B.stock).toBe(0);
      expect(var1B.stockStatus).toBe('OUT_OF_STOCK');
      expect(var1B.availableInOtherBranches).toBe(true);

      expect(var2B.stock).toBe(8);
      expect(var2B.stockStatus).toBe('IN_STOCK');
      expect(var2B.availableInOtherBranches).toBe(false);
      expect(productB.stockTotal).toBe(8);
    });

    it('05. Señalar variante disponible en otra sucursal sin sumar unidades de forma engañosa', async () => {
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[favOpposite], 1]);

      const resA = await service.findAll('cust-uuid-1', { branchId: branchA });
      const var2A = resA.items[0].product.variants.find(
        (v) => v.size === '42',
      )!;

      // En Sucursal A la talla 42 tiene 0 existencias. Se marca availableInOtherBranches: true,
      // pero NUNCA se suman las 8 unidades de Sucursal B a su stock local.
      expect(var2A.stock).toBe(0);
      expect(var2A.stockStatus).toBe('OUT_OF_STOCK');
      expect(var2A.availableInOtherBranches).toBe(true);
      expect(resA.items[0].product.stockTotal).toBe(10); // Solo las 10 de talla 40
    });

    it('04. Ausencia del recurso: debe lanzar NotFoundException si la sucursal no existe en base de datos', async () => {
      const nonExistentBranchId = '99999999-9999-4999-a999-999999999999';

      const mockBranchRepo = {
        findOne: jest.fn().mockResolvedValue(null),
      };
      (service as any).dataSource = {
        getRepository: jest.fn().mockReturnValue(mockBranchRepo),
      };

      await expect(
        service.findAll('cust-uuid-1', { branchId: nonExistentBranchId }),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe mantener agregado global consolidado cuando se omite branchId (retrocompatibilidad)', async () => {
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[favOpposite], 1]);

      const resGlobal = await service.findAll('cust-uuid-1');

      // Sin branchId consolida ambas sucursales (10 + 8 = 18)
      expect(resGlobal.items[0].product.selectedBranchId).toBeNull();
      expect(resGlobal.items[0].product.stockTotal).toBe(18);
      expect(resGlobal.items[0].product.availableInOtherBranches).toBe(false);
    });

    it('03. Debe resolver sucursal predeterminada del cliente cuando se solicita branchId = "default"', async () => {
      const defaultBranchId = '33333333-3333-4333-a333-333333333333';
      const mockBranchRepo = {
        findOne: jest
          .fn()
          .mockResolvedValue({ id: defaultBranchId, isActive: true }),
      };
      const mockAddressRepo = {
        findOne: jest.fn().mockResolvedValue({
          customerId: 'cust-uuid-1',
          departmentId: 1,
          isDefault: true,
        }),
      };

      (service as any).dataSource = {
        getRepository: jest.fn().mockImplementation((entity) => {
          if (
            entity?.name === 'Branch' ||
            entity?.toString().includes('Branch')
          )
            return mockBranchRepo;
          if (
            entity?.name === 'CustomerAddress' ||
            entity?.toString().includes('CustomerAddress')
          )
            return mockAddressRepo;
          return { findOne: jest.fn() };
        }),
      };

      const resolved = await service.resolveEffectiveBranchId(
        'cust-uuid-1',
        'default',
      );
      expect(resolved).toBe(defaultBranchId);
    });

    it('add() con branchId debe proyectar disponibilidad consistente sensible a sucursal', async () => {
      jest
        .spyOn(productRepository, 'findOne')
        .mockResolvedValue(productOppositeInventories);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(favOpposite);

      const res = await service.add(
        'cust-uuid-1',
        'prod-opp-branches',
        branchA,
      );

      expect(res.product.selectedBranchId).toBe(branchA);
      expect(res.product.stockTotal).toBe(10);
      expect(res.product.availableInOtherBranches).toBe(true);
    });
  });

  describe('BE-FIX-FAV-09: Actualizar favoritos al cambiar reserva o venta', () => {
    let cacheService: FavoritesAvailabilityCacheService;
    let publisher: InventoryEventsPublisherService;
    let listener: FavoritesInventoryEventListener;
    let favServiceWithCache: CustomerFavoritesService;

    const singleStockDetail = {
      id: 'det-single-1',
      sku: 'SINGLE-1',
      stock: 1,
      minStock: 5,
      branchId: null,
      inventoryId: 'inv-single-1',
    };

    const singleStockProduct: Product = {
      ...mockProduct,
      id: 'prod-single-stock',
      commercialName: 'Zapato Exclusivo Última Unidad',
      inventoryId: 'inv-single-1',
      variantConfigs: [],
      inventory: {
        id: 'inv-single-1',
        status: InventoryStatus.ACTIVE,
        available: 1,
        stock: 1,
        minStock: 5,
        details: [singleStockDetail],
      } as any,
    };

    const singleStockFavorite: CustomerFavorite = {
      id: 'fav-single-1',
      customerId: 'cust-uuid-1',
      productId: 'prod-single-stock',
      product: singleStockProduct,
      createdAt: new Date(),
    } as any;

    beforeEach(() => {
      cacheService = new FavoritesAvailabilityCacheService();
      publisher = new InventoryEventsPublisherService();
      listener = new FavoritesInventoryEventListener(cacheService, publisher);
      listener.onModuleInit();

      favServiceWithCache = new CustomerFavoritesService(
        favoriteRepository,
        productRepository,
        mockDataSource as DataSource,
        cacheService,
      );
    });

    afterEach(() => {
      listener.onModuleDestroy();
    });

    it('02. Criterio de Aceptación: El indicador vuelve a disponible tras liberar una reserva vigente', async () => {
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[singleStockFavorite], 1]);

      // 1. Simular que hay 1 reserva activa en BD (1 físico - 1 reservado = 0 disponible)
      mockDataSource.query = jest
        .fn()
        .mockResolvedValue([
          { inventory_detail_id: 'det-single-1', reserved_qty: 1 },
        ]);

      // Primera consulta: producto agotado por reserva vigente
      const firstRes = await favServiceWithCache.findAll('cust-uuid-1');
      expect(firstRes.items[0].product.inStock).toBe(false);
      expect(firstRes.items[0].product.availability).toBe('OUT_OF_STOCK');

      // Segunda consulta: debe retornar el resultado cacheado (OUT_OF_STOCK) sin reconsultar SQL
      const cachedRes = await favServiceWithCache.findAll('cust-uuid-1');
      expect(cachedRes.items[0].product.inStock).toBe(false);
      expect(cacheService.getStats().hits).toBe(1);

      // 2. Liberar la reserva vigente -> se emite evento RESERVATION_RELEASED
      mockDataSource.query = jest.fn().mockResolvedValue([]); // Ahora 0 reservas activas en BD
      publisher.publishAvailabilityUpdated(
        new InventoryAvailabilityUpdatedEvent({
          inventoryId: 'inv-single-1',
          productId: 'prod-single-stock',
          productVariantId: 'det-single-1',
          quantity: 1,
          reservedStock: 0,
          reason: 'RESERVATION_RELEASED',
        }),
      );

      // El listener debió invalidar el cache de favoritos para prod-single-stock
      expect(cacheService.get('prod-single-stock', null)).toBeNull();

      // 3. Cliente refresca favoritos tras la liberación: debe ejecutar fallback en caliente
      const refreshedRes = await favServiceWithCache.findAll('cust-uuid-1');

      // CRITERIO DE ACEPTACIÓN: El indicador vuelve a disponible tras liberar la reserva vigente
      expect(refreshedRes.items[0].product.inStock).toBe(true);
      expect(refreshedRes.items[0].product.availability).toBe('LOW_STOCK');
      expect(refreshedRes.items[0].product.stockTotal).toBe(1);
    });

    it('08. Probar secuencia reservar-cancelar mientras el cliente refresca', async () => {
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[singleStockFavorite], 1]);

      // Estado Inicial: Sin reservas -> Disponible
      mockDataSource.query = jest.fn().mockResolvedValue([]);
      const step1 = await favServiceWithCache.findAll('cust-uuid-1');
      expect(step1.items[0].product.inStock).toBe(true);

      // Paso 1: Se crea una reserva de 1 unidad
      mockDataSource.query = jest
        .fn()
        .mockResolvedValue([
          { inventory_detail_id: 'det-single-1', reserved_qty: 1 },
        ]);
      publisher.publishAvailabilityUpdated(
        new InventoryAvailabilityUpdatedEvent({
          inventoryId: 'inv-single-1',
          productId: 'prod-single-stock',
          productVariantId: 'det-single-1',
          quantity: 1,
          reservedStock: 1,
          reason: 'RESERVATION_CREATED',
        }),
      );

      // Cliente refresca -> Ve que el producto ahora está agotado
      const step2 = await favServiceWithCache.findAll('cust-uuid-1');
      expect(step2.items[0].product.inStock).toBe(false);
      expect(step2.items[0].product.availability).toBe('OUT_OF_STOCK');

      // Paso 2: La reserva se cancela / expira / libera
      mockDataSource.query = jest.fn().mockResolvedValue([]);
      publisher.publishAvailabilityUpdated(
        new InventoryAvailabilityUpdatedEvent({
          inventoryId: 'inv-single-1',
          productId: 'prod-single-stock',
          productVariantId: 'det-single-1',
          quantity: 1,
          reservedStock: 0,
          reason: 'RESERVATION_RELEASED',
        }),
      );

      // Cliente refresca de nuevo -> El indicador vuelve inmediatamente a disponible
      const step3 = await favServiceWithCache.findAll('cust-uuid-1');
      expect(step3.items[0].product.inStock).toBe(true);
      expect(step3.items[0].product.availability).toBe('LOW_STOCK');
    });

    it('06. Debe descartar eventos atrasados para no revertir la disponibilidad liberada', async () => {
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[singleStockFavorite], 1]);
      mockDataSource.query = jest.fn().mockResolvedValue([]);

      // 1. Producto consultado y cacheado como disponible en el tiempo T
      const freshRes = await favServiceWithCache.findAll('cust-uuid-1');
      expect(freshRes.items[0].product.inStock).toBe(true);

      // 2. Llega un evento desfasado de reserva ocurrido en T - 10 segundos
      const staleTimestamp = new Date(Date.now() - 10000);
      publisher.publishAvailabilityUpdated(
        new InventoryAvailabilityUpdatedEvent({
          inventoryId: 'inv-single-1',
          productId: 'prod-single-stock',
          productVariantId: 'det-single-1',
          quantity: 1,
          reservedStock: 1,
          reason: 'RESERVATION_CREATED',
          occurredAt: staleTimestamp,
        }),
      );

      // El evento debió ser descartado por atrasado
      expect(cacheService.getStats().staleEventsRejected).toBe(1);
      // La entrada en cache sigue vigente y disponible
      const cached = cacheService.get('prod-single-stock', null);
      expect(cached).toBeDefined();
      expect(cached?.inStock).toBe(true);
    });

    it('07. Fallback a consulta en caliente ante cache miss o ausencia del recurso', async () => {
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[singleStockFavorite], 1]);
      mockDataSource.query = jest.fn().mockResolvedValue([]);

      // Cache completamente vacío
      expect(cacheService.getStats().activeEntries).toBe(0);

      // Consulta en caliente ejecuta la consulta SQL y repuebla el cache
      const res = await favServiceWithCache.findAll('cust-uuid-1');
      expect(res.items[0].product.inStock).toBe(true);
      expect(cacheService.getStats().activeEntries).toBe(1);
      expect(cacheService.getStats().misses).toBe(1);
    });

    it('Límites de cantidades y reservas parciales: stock 5 con reserva 2 mantiene stock disponible 3', async () => {
      const partialProduct: Product = {
        ...mockProduct,
        id: 'prod-partial-5',
        variantConfigs: [],
        inventory: {
          id: 'inv-partial-5',
          status: InventoryStatus.ACTIVE,
          stock: 5,
          minStock: 2,
          details: [
            {
              id: 'det-partial-5',
              stock: 5,
              minStock: 2,
              branchId: null,
              inventoryId: 'inv-partial-5',
            },
          ],
        } as any,
      };
      const partialFav = {
        ...singleStockFavorite,
        productId: 'prod-partial-5',
        product: partialProduct,
      };

      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[partialFav], 1]);

      // Reserva de 2 unidades de 5
      mockDataSource.query = jest
        .fn()
        .mockResolvedValue([
          { inventory_detail_id: 'det-partial-5', reserved_qty: 2 },
        ]);

      const res = await favServiceWithCache.findAll('cust-uuid-1');
      expect(res.items[0].product.inStock).toBe(true);
      expect(res.items[0].product.stockTotal).toBe(3); // 5 - 2 = 3

      // Al liberar la reserva de 2 unidades
      mockDataSource.query = jest.fn().mockResolvedValue([]);
      publisher.publishAvailabilityUpdated(
        new InventoryAvailabilityUpdatedEvent({
          inventoryId: 'inv-partial-5',
          productId: 'prod-partial-5',
          quantity: 2,
          reservedStock: 0,
          reason: 'RESERVATION_RELEASED',
        }),
      );

      const refreshed = await favServiceWithCache.findAll('cust-uuid-1');
      expect(refreshed.items[0].product.inStock).toBe(true);
      expect(refreshed.items[0].product.stockTotal).toBe(5);
    });

    it('Reintento e idempotencia: múltiples eventos de invalidación consecutivos no arrojan errores', async () => {
      expect(() => {
        for (let i = 0; i < 5; i++) {
          publisher.publishAvailabilityUpdated(
            new InventoryAvailabilityUpdatedEvent({
              inventoryId: 'inv-single-1',
              productId: 'prod-single-stock',
              quantity: 1,
              reservedStock: 0,
              reason: 'RESERVATION_RELEASED',
            }),
          );
        }
      }).not.toThrow();
    });
  });

  describe('BE-FIX-FAV-10: Minimizar datos de producto expuestos en favoritos', () => {
    const rawSensitiveProduct: any = {
      id: 'prod-leak-123',
      commercialName: 'Tenis Cómodos & Deportivos 2026!',
      description: 'Tenis de alta durabilidad',
      salePrice: 150.0,
      discount: 10,
      discountStartsAt: new Date('2026-01-01'),
      discountEndsAt: new Date('2026-12-31'),
      status: ProductStatus.ACTIVE,
      isPublished: true,
      publishedAt: new Date('2026-01-01'),
      // Datos internos y sensibles de administración / costos / proveedores
      unitCost: 45.0,
      cost: 45.0,
      purchasePrice: 40.0,
      supplierId: 'supp-sensitive-001',
      supplier: {
        id: 'supp-sensitive-001',
        name: 'Proveedor Textil Confidencial S.A.',
        contactEmail: 'admin@proveedor.com',
        phone: '555-1234',
      },
      purchase: {
        id: 'purch-001',
        invoiceNumber: 'INV-SECRET-999',
      },
      createdById: 'admin-user-uuid-888',
      updatedById: 'admin-user-uuid-999',
      createdBy: { id: 'admin-user-uuid-888', email: 'admin@tienda.com' },
      updatedBy: { id: 'admin-user-uuid-999', email: 'superadmin@tienda.com' },
      pauseReason: 'Auditoría interna de márgenes',
      internalNotes: 'Margen comercial estimado: 65%',
      deletedAt: null,
      inventoryId: 'inv-leak-123',
      inventory: {
        id: 'inv-leak-123',
        status: InventoryStatus.ACTIVE,
        stock: 20,
        available: 20,
        supplierId: 'supp-sensitive-001',
        unitCost: 45.0,
        brand: 'Nike Runner',
        gender: 'UNISEX',
        category: {
          id: 'cat-shoes',
          name: 'Calzado Deportivo',
          slug: 'calzado-deportivo',
          internalAccountingCode: 'ACC-CAT-400',
          parentCategory: { id: 'cat-root', name: 'Deportes' },
        },
        details: [
          {
            id: 'det-leak-1',
            sku: 'SKU-LEAK-42',
            size: '42',
            color: 'Azul',
            stock: 20,
            minStock: 2,
            unitCost: 45.0, // Fuga potencial
            supplierNotes: 'Contrato confidencial lote #4',
          },
        ],
      },
      images: [
        {
          id: 'img-1',
          productId: 'prod-leak-123',
          imageUrl: 'https://cdn.tienda.com/img/front.webp',
          sortOrder: 0,
        },
      ],
      tags: [{ id: 'tag-1', name: 'running' }],
      variantConfigs: [
        {
          id: 'var-cfg-leak-1',
          productId: 'prod-leak-123',
          inventoryDetailId: 'det-leak-1',
          minStock: 2,
          inventoryDetail: {
            id: 'det-leak-1',
            sku: 'SKU-LEAK-42',
            size: '42',
            color: 'Azul',
            stock: 20,
            minStock: 2,
            unitCost: 45.0,
            supplierNotes: 'Contrato confidencial lote #4',
          },
        },
      ],
    };

    const rawFavoriteWithCustomer: any = {
      id: 'fav-uuid-sensitive-1',
      customerId: 'cust-sensitive-1',
      productId: 'prod-leak-123',
      product: rawSensitiveProduct,
      createdAt: new Date('2026-08-25T14:30:00.000Z'),
      // Relación ORM customer con datos personales que no deben exponerse
      customer: {
        id: 'cust-sensitive-1',
        email: 'cliente.privado@email.com',
        password_hash: '$2b$10$SecretHashedPassword1234567890',
        phone: '+525512345678',
        role: 'CUSTOMER',
      },
    };

    it('02. Criterio de Aceptación: Un favorito no revela costos, proveedores ni datos internos en findAll()', async () => {
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[rawFavoriteWithCustomer], 1]);
      mockDataSource.query = jest.fn().mockResolvedValue([]);

      const result = await service.findAll('cust-sensitive-1');
      expect(result.items).toHaveLength(1);

      const favItem: any = result.items[0];
      const prod: any = favItem.product;

      // 1. Whitelist permitida
      expect(favItem.favoriteId).toBe('fav-uuid-sensitive-1');
      expect(favItem.createdAt).toBe('2026-08-25T14:30:00.000Z');
      expect(prod.id).toBe('prod-leak-123');
      expect(prod.commercialName).toBe('Tenis Cómodos & Deportivos 2026!');
      expect(prod.name).toBe('Tenis Cómodos & Deportivos 2026!');
      expect(prod.slug).toBe('tenis-comodos-deportivos-2026');
      expect(prod.salePrice).toBe('150.00');
      expect(prod.effectivePrice).toBe('135.00');
      expect(prod.finalPrice).toBe('135.00');
      expect(prod.hasDiscount).toBe(true);
      expect(prod.inStock).toBe(true);
      expect(prod.stockTotal).toBe(20);

      // 2. EXCLUSIÓN ESTRICTA: Costos de compra
      expect(prod.unitCost).toBeUndefined();
      expect(prod.unit_cost).toBeUndefined();
      expect(prod.cost).toBeUndefined();
      expect(prod.purchasePrice).toBeUndefined();

      // 3. EXCLUSIÓN ESTRICTA: Proveedor y compras
      expect(prod.supplier).toBeUndefined();
      expect(prod.supplierId).toBeUndefined();
      expect(prod.purchase).toBeUndefined();
      expect(prod.purchaseId).toBeUndefined();

      // 4. EXCLUSIÓN ESTRICTA: Metadatos de administración / auditoría
      expect(prod.createdById).toBeUndefined();
      expect(prod.updatedById).toBeUndefined();
      expect(prod.createdBy).toBeUndefined();
      expect(prod.updatedBy).toBeUndefined();
      expect(prod.pauseReason).toBeUndefined();
      expect(prod.internalNotes).toBeUndefined();
      expect(prod.deletedAt).toBeUndefined();

      // 5. EXCLUSIÓN ESTRICTA: Relaciones ORM crudas
      expect(prod.inventory).toBeUndefined();
      expect(favItem.customer).toBeUndefined();
      expect(favItem.customerId).toBeUndefined();
    });

    it('05. Excluir costo de compra, proveedor y datos internos en POST add()', async () => {
      jest
        .spyOn(productRepository, 'findOne')
        .mockResolvedValue(rawSensitiveProduct);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(null);
      jest
        .spyOn(favoriteRepository, 'save')
        .mockResolvedValue(rawFavoriteWithCustomer);
      mockDataSource.query = jest.fn().mockResolvedValue([]);

      const result: any = await service.add(
        'cust-sensitive-1',
        'prod-leak-123',
      );

      expect(result.favoriteId).toBe('fav-uuid-sensitive-1');
      expect(result.customer).toBeUndefined();
      expect(result.customerId).toBeUndefined();

      const prod = result.product;
      expect(prod.unitCost).toBeUndefined();
      expect(prod.supplier).toBeUndefined();
      expect(prod.supplierId).toBeUndefined();
      expect(prod.createdById).toBeUndefined();
      expect(prod.pauseReason).toBeUndefined();
      expect(prod.inventory).toBeUndefined();
    });

    it('06. Revisar nested DTO para filtrar relaciones completas de ORM (variants y category)', () => {
      const summary = FavoriteProductSummaryDto.fromPublicDto(
        rawSensitiveProduct,
        false,
      );

      // Variantes nested sanitizadas
      expect(summary.variants).toBeDefined();
      expect(summary.variants).toHaveLength(1);
      const variant: any = summary.variants[0];
      expect(variant.id).toBe('var-cfg-leak-1');
      expect(variant.sku).toBe('SKU-LEAK-42');
      expect(variant.size).toBe('42');
      expect(variant.color).toBe('Azul');
      expect(variant.stock).toBe(20);
      expect(variant.stockStatus).toBe('IN_STOCK');

      // Las variantes nested NO deben contener unitCost, supplierNotes ni inventoryDetail
      expect(variant.unitCost).toBeUndefined();
      expect(variant.supplierNotes).toBeUndefined();
      expect(variant.inventoryDetail).toBeUndefined();

      // Categoría nested sanitizada
      expect(summary.category).toEqual({
        id: 'cat-shoes',
        name: 'Calzado Deportivo',
        slug: 'calzado-deportivo',
      });
      expect((summary.category as any).internalAccountingCode).toBeUndefined();
      expect((summary.category as any).parentCategory).toBeUndefined();
    });

    it('04. Generar slug seguro y URL-friendly a partir del nombre comercial', () => {
      expect(
        FavoriteProductSummaryDto.generateSlug(
          'Camisa Manga Larga Niño & Niña 2026!',
        ),
      ).toBe('camisa-manga-larga-nino-nina-2026');
      expect(
        FavoriteProductSummaryDto.generateSlug(
          '   ¡SÚPER OFERTA! Zapatos Café #42   ',
        ),
      ).toBe('super-oferta-zapatos-cafe-42');
      expect(FavoriteProductSummaryDto.generateSlug('')).toBe('');
    });

    it('08. Snapshot de DTO público sin atributos privados (Exact Whitelist)', () => {
      const summary = FavoriteProductSummaryDto.fromPublicDto(
        rawSensitiveProduct,
        false,
      );
      const favoriteResponse = FavoriteResponseDto.fromEntity(
        rawFavoriteWithCustomer,
        summary,
      );

      // Snapshot de las propiedades de primer nivel de FavoriteResponseDto
      const rootKeys = Object.keys(favoriteResponse).sort();
      expect(rootKeys).toEqual(['createdAt', 'favoriteId', 'product'].sort());

      // Snapshot de las propiedades permitidas en FavoriteProductSummaryDto
      const productKeys = Object.keys(summary);
      const forbiddenKeys = [
        'unitCost',
        'unit_cost',
        'cost',
        'purchasePrice',
        'supplier',
        'supplierId',
        'supplier_id',
        'purchase',
        'purchaseId',
        'createdById',
        'updatedById',
        'createdBy',
        'updatedBy',
        'pauseReason',
        'internalNotes',
        'deletedAt',
        'inventory',
      ];

      for (const forbidden of forbiddenKeys) {
        expect(productKeys).not.toContain(forbidden);
        expect((summary as any)[forbidden]).toBeUndefined();
      }
    });

    it('09. Entradas inválidas / anómalas: maneja producto sin nombre o con precios nulos de forma segura', () => {
      const dirtyProduct: any = {
        id: 'prod-dirty-1',
        commercialName: null,
        name: null,
        salePrice: null,
        effectivePrice: null,
        category: null,
        images: null,
        tags: null,
        variants: null,
      };

      const summary = FavoriteProductSummaryDto.fromPublicDto(
        dirtyProduct,
        false,
      );

      expect(summary.id).toBe('prod-dirty-1');
      expect(summary.commercialName).toBe('');
      expect(summary.name).toBe('');
      expect(summary.slug).toBe('');
      expect(summary.salePrice).toBe('0.00');
      expect(summary.effectivePrice).toBe('0.00');
      expect(summary.category).toBeNull();
      expect(summary.images).toEqual([]);
      expect(summary.tags).toEqual([]);
      expect(summary.variants).toEqual([]);
      expect(summary.inStock).toBe(false);
      expect(summary.stockTotal).toBe(0);
    });

    it('09. Ausencia del recurso: add() con producto no encontrado o soft-deleted no revela datos', async () => {
      jest.spyOn(productRepository, 'findOne').mockResolvedValue(null);

      await expect(
        service.add('cust-sensitive-1', 'prod-inexistente'),
      ).rejects.toThrow(NotFoundException);
    });

    it('09. Reintento e Idempotencia de serialización: múltiples llamadas consecutivas no mutan ni acumulan claves', () => {
      const summary1 = FavoriteProductSummaryDto.fromPublicDto(
        rawSensitiveProduct,
        false,
      );
      const summary2 = FavoriteProductSummaryDto.fromPublicDto(
        rawSensitiveProduct,
        false,
      );

      expect(summary1).toEqual(summary2);
      expect(Object.keys(summary1)).toEqual(Object.keys(summary2));
    });
  });

  describe('BE-FIX-FAV-11: Establecer orden y paginación estables', () => {
    // 5 favoritos sintéticos ordenados por fecha descendente
    const baseDate = new Date('2026-08-25T12:00:00.000Z');
    const makeFav = (
      id: string,
      dateOffsetMinutes: number,
      prodId: string,
    ): CustomerFavorite => ({
      id,
      customerId: 'cust-uuid-pag',
      productId: prodId,
      customer: {} as any,
      product: {
        ...mockProduct,
        id: prodId,
        commercialName: `Producto ${id}`,
      },
      createdAt: new Date(baseDate.getTime() - dateOffsetMinutes * 60000),
    });

    const favF1 = makeFav('fav-id-01', 0, 'prod-01'); // T0 (más reciente)
    const favF2 = makeFav('fav-id-02', 10, 'prod-02'); // T-10m
    const favF3 = makeFav('fav-id-03', 20, 'prod-03'); // T-20m
    const favF4 = makeFav('fav-id-04', 30, 'prod-04'); // T-30m
    const favF5 = makeFav('fav-id-05', 40, 'prod-05'); // T-40m (más antiguo)

    it('02 & 08. Criterio de Aceptación: Recorrer páginas no omite ni repite elementos inalterados', async () => {
      mockDataSource.query = jest.fn().mockResolvedValue([]);

      // PÁGINA 1: limit = 2 (pide 3 registros a BD para evaluar hasNext)
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockImplementation(async (options: any) => {
          if (!options.where[0]) {
            // Primera página sin cursor: devuelve [F1, F2, F3]
            return [[favF1, favF2, favF3], 5];
          }
          return [[], 5];
        });

      const page1 = await service.findAll('cust-uuid-pag', { limit: 2 });
      expect(page1.items).toHaveLength(2);
      expect(page1.items.map((i) => i.favoriteId)).toEqual([
        'fav-id-01',
        'fav-id-02',
      ]);
      expect(page1.hasNext).toBe(true);
      expect(page1.nextCursor).toBeDefined();

      const cursor1 = page1.nextCursor!;
      const decoded1 = FavoriteCursorUtil.decode(cursor1);
      expect(decoded1.id).toBe('fav-id-02');

      // PÁGINA 2: limit = 2 con cursor de F2 (devuelve [F3, F4, F5])
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockImplementation(async (options: any) => {
          expect(options.skip).toBe(0); // Keyset O(1)
          expect(options.take).toBe(3); // limit + 1
          return [[favF3, favF4, favF5], 5];
        });

      const page2 = await service.findAll('cust-uuid-pag', {
        limit: 2,
        cursor: cursor1,
      });
      expect(page2.items).toHaveLength(2);
      expect(page2.items.map((i) => i.favoriteId)).toEqual([
        'fav-id-03',
        'fav-id-04',
      ]);
      expect(page2.hasNext).toBe(true);
      expect(page2.nextCursor).toBeDefined();

      const cursor2 = page2.nextCursor!;
      const decoded2 = FavoriteCursorUtil.decode(cursor2);
      expect(decoded2.id).toBe('fav-id-04');

      // PÁGINA 3: limit = 2 con cursor de F4 (devuelve solo [F5])
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockImplementation(async () => {
          return [[favF5], 5];
        });

      const page3 = await service.findAll('cust-uuid-pag', {
        limit: 2,
        cursor: cursor2,
      });
      expect(page3.items).toHaveLength(1);
      expect(page3.items.map((i) => i.favoriteId)).toEqual(['fav-id-05']);
      expect(page3.hasNext).toBe(false);
      expect(page3.nextCursor).toBeNull();

      // Verificación estricta: La unión de todas las páginas no tiene ningún duplicado ni omisión
      const allFetchedIds = [
        ...page1.items.map((i) => i.favoriteId),
        ...page2.items.map((i) => i.favoriteId),
        ...page3.items.map((i) => i.favoriteId),
      ];
      expect(allFetchedIds).toEqual([
        'fav-id-01',
        'fav-id-02',
        'fav-id-03',
        'fav-id-04',
        'fav-id-05',
      ]);
      expect(new Set(allFetchedIds).size).toBe(5);
    });

    it('06. Mantener consistencia cuando se elimina o agrega un favorito a media navegación', async () => {
      mockDataSource.query = jest.fn().mockResolvedValue([]);

      // 1. Cliente leyó Página 1 y obtuvo cursor de F2
      const cursorAfterF2 = FavoriteCursorUtil.encode(
        favF2.createdAt,
        favF2.id,
      );

      // 2. Simulación: Un usuario insertó concurrentemente un favorito nuevo F0 con fecha muy reciente,
      // o se eliminó F1 de la página 1.
      // En paginación por offset (skip=2), F2 reaparecería en la página 2 (duplicación) o F3 se saltaría (omisión).
      // En paginación por cursor, la cláusula SQL busca WHERE (createdAt < F2.createdAt) OR (createdAt = F2.createdAt AND id > F2.id)
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockImplementation(async (options: any) => {
          // Valida que la consulta keyset se basa en el cursor y no en offset
          expect(options.skip).toBe(0);
          expect(options.where).toHaveLength(2);
          return [[favF3, favF4], 5];
        });

      const page2 = await service.findAll('cust-uuid-pag', {
        limit: 2,
        cursor: cursorAfterF2,
      });

      // Los elementos devueltos son estrictamente F3 y F4: ni se repitió F2 ni se omitió F3
      expect(page2.items.map((i) => i.favoriteId)).toEqual([
        'fav-id-03',
        'fav-id-04',
      ]);
    });

    it('05. Devolver hasNext y cursor siguiente sin contar filas ocultas (filterUnavailable: true)', async () => {
      mockDataSource.query = jest.fn().mockResolvedValue([]);

      // Producto inactivo / despublicado
      const inactiveProduct: Product = {
        ...mockProduct,
        id: 'prod-inactive',
        isPublished: false,
        status: ProductStatus.INACTIVE,
      };
      const favInactive = makeFav('fav-inactive-1', 15, 'prod-inactive');
      favInactive.product = inactiveProduct;

      // BD devuelve F1, favInactive y F2
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[favF1, favInactive, favF2], 3]);

      const result = await service.findAll('cust-uuid-pag', {
        limit: 10,
        filterUnavailable: true,
      });

      // Se entregaron solo F1 y F2 comercializables
      expect(result.items.map((i) => i.favoriteId)).toEqual([
        'fav-id-01',
        'fav-id-02',
      ]);
      // Al ser el último elemento de la colección, hasNext es false
      expect(result.hasNext).toBe(false);
      expect(result.nextCursor).toBeNull();
    });

    it('04 & 09. Entradas inválidas: rechaza cursor corrupto con 400 BadRequestException (INVALID_CURSOR)', async () => {
      await expect(
        service.findAll('cust-uuid-pag', { cursor: 'cursor-invalido-123' }),
      ).rejects.toThrow(BadRequestException);

      const corruptedJsonCursor = Buffer.from(
        '{"fecha": "2026-01-01"}',
      ).toString('base64url');
      await expect(
        service.findAll('cust-uuid-pag', { cursor: corruptedJsonCursor }),
      ).rejects.toThrow(BadRequestException);
    });

    it('07. Evitar paginación por offset costosa para colecciones grandes (Keyset seek O(1))', async () => {
      const cursor = FavoriteCursorUtil.encode(favF3.createdAt, favF3.id);
      const findSpy = jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[favF4], 1000]);

      await service.findAll('cust-uuid-pag', { limit: 50, cursor });

      expect(findSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 0, // Inmune al scan costoso O(N)
          take: 51, // limit + 1
          order: { createdAt: 'DESC', id: 'ASC' },
        }),
      );
    });

    it('09. Ausencia del recurso: cursor en el final de la colección devuelve items vacíos sin error', async () => {
      const cursorEnd = FavoriteCursorUtil.encode(favF5.createdAt, favF5.id);
      jest.spyOn(favoriteRepository, 'findAndCount').mockResolvedValue([[], 5]);

      const result = await service.findAll('cust-uuid-pag', {
        limit: 10,
        cursor: cursorEnd,
      });

      expect(result.items).toEqual([]);
      expect(result.hasNext).toBe(false);
      expect(result.nextCursor).toBeNull();
    });

    it('09. Reintento de la misma operación: llamadas repetidas con igual cursor son deterministas', async () => {
      const cursor = FavoriteCursorUtil.encode(favF1.createdAt, favF1.id);
      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[favF2], 5]);

      const res1 = await service.findAll('cust-uuid-pag', { limit: 1, cursor });
      const res2 = await service.findAll('cust-uuid-pag', { limit: 1, cursor });

      expect(res1.items).toEqual(res2.items);
      expect(res1.hasNext).toBe(res2.hasNext);
      expect(res1.nextCursor).toBe(res2.nextCursor);
    });
  });

  describe('BE-FIX-FAV-12: Evitar referencia huérfana al borrar cliente', () => {
    it('04 & 08. handleCustomerDeletion: purga favoritos asociados al cliente al eliminar cuenta (sin PII)', async () => {
      jest
        .spyOn(favoriteRepository, 'delete')
        .mockResolvedValue({ affected: 4, raw: [] });

      const result = await service.handleCustomerDeletion('cust-uuid-del');

      expect(favoriteRepository.delete).toHaveBeenCalledWith({
        customerId: 'cust-uuid-del',
      });
      expect(result.deletedFavoritesCount).toBe(4);
    });

    it('09. handleCustomerDeletion: es idempotente y retorna 0 si no tenía favoritos', async () => {
      jest
        .spyOn(favoriteRepository, 'delete')
        .mockResolvedValue({ affected: 0, raw: [] });

      const result = await service.handleCustomerDeletion('cust-uuid-empty');

      expect(result.deletedFavoritesCount).toBe(0);
    });

    it('06. cleanupOrphanFavorites: purga referencias huérfanas físicas y lógicas vía DataSource', async () => {
      mockDataSource.query = jest.fn().mockResolvedValue([[], 7]);

      const result = await service.cleanupOrphanFavorites();

      expect(mockDataSource.query).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM "customer_favorites"'),
      );
      expect(result.deletedCount).toBe(7);
    });

    it('06. cleanupOrphanFavorites: maneja excepciones de base de datos de forma resiliente', async () => {
      mockDataSource.query = jest
        .fn()
        .mockRejectedValue(new Error('DB Timeout'));

      const result = await service.cleanupOrphanFavorites();

      expect(result.deletedCount).toBe(0);
    });
  });

  describe('BE-FIX-FAV-13: Mantener consistencia del contador de favoritos', () => {
    it('02 & 04. Criterio de Aceptación: El total visual coincide con relaciones únicas persistidas', async () => {
      mockDataSource.query = jest.fn().mockResolvedValue([{ count: 42 }]);

      const count = await service.getProductFavoritesCount('prod-uuid-1');

      expect(count).toBe(42);
      expect(mockDataSource.query).toHaveBeenCalledWith(
        expect.stringContaining('COUNT(DISTINCT cf.customer_id)'),
        ['prod-uuid-1'],
      );
    });

    it('06. Evitar recuentos duplicados por reintento de POST: isFavorite devuelve contador consistente', async () => {
      jest.spyOn(favoriteRepository, 'count').mockResolvedValue(1);
      mockDataSource.query = jest.fn().mockResolvedValue([{ count: 5 }]);

      const status = await service.isFavorite('cust-1', 'prod-uuid-1');

      expect(status.isFavorite).toBe(true);
      expect(status.favoritesCount).toBe(5);
    });

    it('04. getProductFavoritesCountBatch: deriva conteos en lote en una sola consulta O(1)', async () => {
      mockDataSource.query = jest.fn().mockResolvedValue([
        { product_id: 'prod-A', count: 10 },
        { product_id: 'prod-B', count: 25 },
      ]);

      const map = await service.getProductFavoritesCountBatch([
        'prod-A',
        'prod-B',
        'prod-C',
      ]);

      expect(map.get('prod-A')).toBe(10);
      expect(map.get('prod-B')).toBe(25);
      expect(map.get('prod-C')).toBe(0);
    });

    it('07. reconcileFavoriteCounts: evalúa y reconstruye contadores sin divergencias', async () => {
      mockDataSource.query = jest
        .fn()
        .mockResolvedValue([{ product_id: 'prod-A', count: 15 }]);

      const reconciliation = await service.reconcileFavoriteCounts(['prod-A']);

      expect(reconciliation.checkedProducts).toBe(1);
      expect(reconciliation.divergentProducts).toBe(0);
      expect(reconciliation.reconciledMap['prod-A']).toBe(15);
    });

    it('08. Operaciones simultáneas en el mismo producto: dos clientes simultáneos no generan drift', async () => {
      mockDataSource.query = jest.fn().mockResolvedValue([{ count: 2 }]);

      const [countClientA, countClientB] = await Promise.all([
        service.getProductFavoritesCount('prod-concurrente'),
        service.getProductFavoritesCount('prod-concurrente'),
      ]);

      expect(countClientA).toBe(2);
      expect(countClientB).toBe(2);
    });

    it('09. Entradas inválidas / vacías: getProductFavoritesCountBatch con lista vacía retorna mapa vacío', async () => {
      const map = await service.getProductFavoritesCountBatch([]);
      expect(map.size).toBe(0);
    });
  });

  describe('BE-FIX-FAV-14: Crear contratos de prueba de todos los favoritos', () => {
    it('02 & 04. Criterio de Aceptación: Nunca se marca agotado por ausencia de relaciones ORM (físico positivo en variantes)', async () => {
      // Producto con inventario general en 0, pero con existencias reales en variantConfigs / inventory_details
      const productWithPositiveVariants: Product = {
        ...mockProduct,
        id: 'prod-variants-positive-14',
        inventory: {
          id: 'inv-positive-14',
          status: InventoryStatus.ACTIVE,
          stock: 0, // Parecía 0 a nivel de cabecera antes del fix
          details: [
            {
              id: 'det-pos-1',
              sku: 'SKU-V-1',
              size: '42',
              color: '#000',
              stock: 8,
              minStock: 2,
            },
            {
              id: 'det-pos-2',
              sku: 'SKU-V-2',
              size: '44',
              color: '#FFF',
              stock: 4,
              minStock: 2,
            },
          ],
        } as any,
        variantConfigs: [
          {
            id: 'vc-1',
            inventoryDetailId: 'det-pos-1',
            inventoryDetail: {
              id: 'det-pos-1',
              sku: 'SKU-V-1',
              size: '42',
              color: '#000',
              stock: 8,
              minStock: 2,
            },
          } as any,
          {
            id: 'vc-2',
            inventoryDetailId: 'det-pos-2',
            inventoryDetail: {
              id: 'det-pos-2',
              sku: 'SKU-V-2',
              size: '44',
              color: '#FFF',
              stock: 4,
              minStock: 2,
            },
          } as any,
        ],
      };

      const favPositive = {
        ...mockFavorite,
        id: 'fav-positive-14',
        productId: 'prod-variants-positive-14',
        product: productWithPositiveVariants,
      };

      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[favPositive], 1]);
      mockDataSource.query = jest.fn().mockResolvedValue([]); // Sin reservas activas

      const res = await service.findAll('cust-uuid-1');

      expect(res.items).toHaveLength(1);
      const productRes = res.items[0].product;

      // El producto NUNCA se marca como agotado: refleja stock consolidado real de 12 unidades (8 + 4)
      expect(productRes.inStock).toBe(true);
      expect(productRes.availability).toBe('IN_STOCK');
      expect(productRes.stockTotal).toBe(12);
      expect(productRes.availableSizes).toEqual(['42', '44']);
    });

    it('03. Preparar producto agotado físico vs producto totalmente reservado', async () => {
      // 1. Producto agotado físico (stock 0 real)
      const physicalOutOfStockProduct: Product = {
        ...mockProduct,
        id: 'prod-physical-zero',
        inventory: {
          id: 'inv-zero',
          status: InventoryStatus.ACTIVE,
          stock: 0,
          details: [{ id: 'det-zero', stock: 0, minStock: 2 }],
        } as any,
        variantConfigs: [],
      };

      // 2. Producto totalmente reservado (stock físico 5, reservas activas 5 -> disponible 0)
      const fullyReservedProduct: Product = {
        ...mockProduct,
        id: 'prod-fully-reserved',
        inventory: {
          id: 'inv-reserved',
          status: InventoryStatus.ACTIVE,
          stock: 5,
          details: [{ id: 'det-res', stock: 5, minStock: 2 }],
        } as any,
        variantConfigs: [],
      };

      const favZero = {
        ...mockFavorite,
        id: 'fav-z',
        productId: 'prod-physical-zero',
        product: physicalOutOfStockProduct,
      };
      const favReserved = {
        ...mockFavorite,
        id: 'fav-r',
        productId: 'prod-fully-reserved',
        product: fullyReservedProduct,
      };

      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[favZero, favReserved], 2]);

      // Reserva de 5 unidades sobre det-res
      mockDataSource.query = jest
        .fn()
        .mockResolvedValue([
          { inventory_detail_id: 'det-res', reserved_qty: 5 },
        ]);

      const res = await service.findAll('cust-uuid-1');

      // Ambos productos deben marcarse correctamente como agotados
      expect(res.items[0].product.inStock).toBe(false);
      expect(res.items[0].product.availability).toBe('OUT_OF_STOCK');
      expect(res.items[0].product.stockTotal).toBe(0);

      expect(res.items[1].product.inStock).toBe(false);
      expect(res.items[1].product.availability).toBe('OUT_OF_STOCK');
      expect(res.items[1].product.stockTotal).toBe(0);
    });

    it('06. Comparar disponibilidad con endpoint público de producto (Paridad Contractual 100%)', async () => {
      mockDataSource.query = jest.fn().mockResolvedValue([]);

      const testProduct = mockProduct;
      const netStockMap = new Map<string, number>([['det-1', 10]]);

      // DTO público del catálogo
      const catalogDto = PublicProductResponseDto.fromEntity(
        testProduct,
        80.0,
        true,
        netStockMap,
        null,
      );

      // DTO de favoritos
      const summaryDto = FavoriteProductSummaryDto.fromPublicDto(
        catalogDto,
        false,
      );

      // Verificación de paridad estricta de contrato
      expect(summaryDto.id).toBe(catalogDto.id);
      expect(summaryDto.availability).toBe(catalogDto.availability);
      expect(summaryDto.inStock).toBe(catalogDto.inStock);
      expect(summaryDto.stockTotal).toBe(catalogDto.stockTotal);
      expect(summaryDto.salePrice).toBe(catalogDto.salePrice);
      expect(summaryDto.effectivePrice).toBe(catalogDto.effectivePrice);
      expect(summaryDto.hasDiscount).toBe(catalogDto.hasDiscount);
      expect(summaryDto.availableSizes).toEqual(catalogDto.availableSizes);
    });

    it('07. Rendimiento de listado paginado: Zero N+1 queries al resolver múltiples productos', async () => {
      // 3 productos sin detalles de inventario precargados
      const prodA = {
        ...mockProduct,
        id: 'p-1',
        inventory: { id: 'inv-1', details: [] } as any,
        variantConfigs: [],
      };
      const prodB = {
        ...mockProduct,
        id: 'p-2',
        inventory: { id: 'inv-2', details: [] } as any,
        variantConfigs: [],
      };
      const prodC = {
        ...mockProduct,
        id: 'p-3',
        inventory: { id: 'inv-3', details: [] } as any,
        variantConfigs: [],
      };

      const favs = [
        { ...mockFavorite, id: 'f-1', productId: 'p-1', product: prodA },
        { ...mockFavorite, id: 'f-2', productId: 'p-2', product: prodB },
        { ...mockFavorite, id: 'f-3', productId: 'p-3', product: prodC },
      ];

      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([favs, 3]);
      mockDataSource.query = jest.fn().mockResolvedValue([]);

      const mockDetailsFind = jest.fn().mockResolvedValue([
        { id: 'd-1', inventoryId: 'inv-1', stock: 5 },
        { id: 'd-2', inventoryId: 'inv-2', stock: 5 },
        { id: 'd-3', inventoryId: 'inv-3', stock: 5 },
      ]);
      (service as any).dataSource.getRepository = jest.fn().mockReturnValue({
        find: mockDetailsFind,
      });

      const res = await service.findAll('cust-uuid-1');

      expect(res.items).toHaveLength(3);
      // Se resolvió en un único lote agrupado In(['inv-1', 'inv-2', 'inv-3'])
      expect(mockDetailsFind).toHaveBeenCalledTimes(1);
    });
  });

  describe('BE-FIX-FAV-15: Documentar política pública de favoritos y stock', () => {
    it('02 & 03. Caso Exitoso: El Frontend integra el estado canónico sin lógica de stock paralela', async () => {
      mockDataSource.query = jest.fn().mockResolvedValue([]);
      const fav = {
        ...mockFavorite,
        product: {
          ...mockProduct,
          inventory: {
            id: 'inv-fav15',
            stock: 20,
            reserved: 2,
            details: [
              {
                id: 'det-fav15-m',
                size: 'M',
                color: '#000000',
                stock: 10,
                minStock: 2,
              },
              {
                id: 'det-fav15-l',
                size: 'L',
                color: '#000000',
                stock: 8,
                minStock: 2,
              },
            ],
          } as any,
          variantConfigs: [],
        },
      };

      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[fav], 1]);

      const res = await service.findAll('cust-uuid-1');
      const product = res.items[0].product;

      // El equipo frontend simplemente lee estos valores autoritativos
      expect(product.inStock).toBe(true);
      expect(product.availability).toBe('IN_STOCK');
      expect(product.isDeactivated).toBe(false);
      expect(product.availableInOtherBranches).toBe(false);
      expect(product.availableSizes).toEqual(
        expect.arrayContaining(['M', 'L']),
      );
      expect(product.stockTotal).toBe(18); // 10 + 8

      // Whitelist estricta: nunca revela datos privados de administración
      expect((product as any).unitCost).toBeUndefined();
      expect((product as any).supplier).toBeUndefined();
      expect((product as any).purchase).toBeUndefined();
    });

    it('09. Entradas inválidas: Petición con sucursal inexistente arroja 404 BRANCH_NOT_FOUND', async () => {
      (service as any).dataSource = {
        getRepository: jest.fn().mockReturnValue({
          findOne: jest.fn().mockResolvedValue(null),
        }),
      };

      await expect(
        service.findAll('cust-uuid-1', {
          branchId: '00000000-0000-0000-0000-000000000000',
        } as any),
      ).rejects.toThrow(NotFoundException);
    });

    it('09. Ausencia del recurso: Alta con producto inexistente arroja 404 PRODUCT_NOT_FOUND', async () => {
      jest.spyOn(productRepository, 'findOne').mockResolvedValue(null);

      await expect(
        service.add('cust-uuid-1', '00000000-0000-0000-0000-000000000000'),
      ).rejects.toThrow(NotFoundException);
    });

    it('09. Límites de cantidades y reservas: Totalmente reservado proyecta inStock = false y OUT_OF_STOCK', async () => {
      mockDataSource.query = jest.fn().mockResolvedValue([]);
      const fav = {
        ...mockFavorite,
        product: {
          ...mockProduct,
          inventory: {
            id: 'inv-fav15-res',
            stock: 10,
            reserved: 10, // Stock disponible neto = 0
            details: [],
          } as any,
          variantConfigs: [],
        },
      };

      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[fav], 1]);

      const res = await service.findAll('cust-uuid-1');
      const product = res.items[0].product;

      expect(product.inStock).toBe(false);
      expect(product.availability).toBe('OUT_OF_STOCK');
      expect(product.stockTotal).toBe(0);
    });

    it('09. Reintento de la misma operación: Alta es idempotente y no genera duplicados', async () => {
      jest.spyOn(productRepository, 'findOne').mockResolvedValue(mockProduct);
      jest.spyOn(favoriteRepository, 'findOne').mockResolvedValue(mockFavorite);
      const saveSpy = jest.spyOn(favoriteRepository, 'save');

      // Primer intento y reintento consecutivo
      const res1 = await service.add('cust-uuid-1', mockProduct.id);
      const res2 = await service.add('cust-uuid-1', mockProduct.id);

      expect(res1.favoriteId).toBe(res2.favoriteId);
      expect(saveSpy).not.toHaveBeenCalled(); // No inserta filas duplicadas
    });

    it('06 & 09. Producto desactivado: Proyecta isDeactivated = true e inStock = false sin arrojar error', async () => {
      mockDataSource.query = jest.fn().mockResolvedValue([]);
      const fav = {
        ...mockFavorite,
        product: {
          ...mockProduct,
          isPublished: false, // Despublicado
          inventory: { id: 'inv-unpub', stock: 10, details: [] } as any,
          variantConfigs: [],
        },
      };

      jest
        .spyOn(favoriteRepository, 'findAndCount')
        .mockResolvedValue([[fav], 1]);

      const res = await service.findAll('cust-uuid-1');
      const product = res.items[0].product;

      expect(product.isDeactivated).toBe(true);
      expect(product.inStock).toBe(false);
      expect(product.availability).toBe('OUT_OF_STOCK');
    });
  });
});
