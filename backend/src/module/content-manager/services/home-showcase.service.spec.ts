import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { HomeShowcaseService } from './home-showcase.service';
import { Product } from '../../products/entities/product.entity';
import { ProductStatus } from '../../products/enums/product-status.enum';
import { OrderItem } from '../../orders/entities/order-item.entity';
import { Order } from '../../orders/entities/order.entity';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { InventoryStatus } from '../../inventory/enums/inventory-status.enum';
import {
  DEFAULT_HOME_SHOWCASE_LIMIT,
  MAX_HOME_SHOWCASE_LIMIT,
} from '../constants/home-showcase.constants';

describe('HomeShowcaseService (*.spec.ts)', () => {
  let service: HomeShowcaseService;
  let dataSource: jest.Mocked<Partial<DataSource>>;
  let mockQueryBuilder: any;

  beforeEach(async () => {
    mockQueryBuilder = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      addGroupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getRawMany: jest.fn(),
    };

    dataSource = {
      createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HomeShowcaseService,
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<HomeShowcaseService>(HomeShowcaseService);
  });

  describe('Test 1 (Más vendidos)', () => {
    it('debe calcular la suma agregada de cantidades vendidas, desempate determinista, límite N y excluir productos inactivos', async () => {
      const mockRawResults = [
        {
          id: 'prod-uuid-1',
          name: 'Zapatillas Deportivas Pro',
          salePrice: '120.00',
          discount: '0',
          discountStartsAt: null,
          discountEndsAt: null,
          totalSold: '45',
          productImageUrl: '/uploads/products/zapatillas-pro.webp',
          inventoryImageUrl: null,
        },
      ];
      mockQueryBuilder.getRawMany.mockResolvedValue(mockRawResults);

      const requestedLimit = 6;
      const result = await service.getBestSellers(requestedLimit);

      expect(dataSource.createQueryBuilder).toHaveBeenCalledTimes(1);
      expect(mockQueryBuilder.from).toHaveBeenCalledWith(Product, 'p');
      expect(mockQueryBuilder.innerJoin).toHaveBeenCalledWith(
        OrderItem,
        'oi',
        'oi."productId" = p.id',
      );
      expect(mockQueryBuilder.innerJoin).toHaveBeenCalledWith(
        Order,
        'o',
        'o.id = oi."orderId" AND o.status != :cancelledStatus',
        { cancelledStatus: OrderStatus.CANCELLED },
      );

      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'p.deleted_at IS NULL',
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.status = :activeStatus',
        { activeStatus: ProductStatus.ACTIVE },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.is_published = :isPublished',
        { isPublished: true },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        '(inv.id IS NULL OR (inv.status != :outOfStock AND inv.deleted_at IS NULL))',
        { outOfStock: InventoryStatus.OUT_OF_STOCK },
      );

      expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith(
        'SUM(oi.quantity)',
        'DESC',
      );
      expect(mockQueryBuilder.addOrderBy).toHaveBeenCalledWith('p.id', 'ASC');
      expect(mockQueryBuilder.limit).toHaveBeenCalledWith(requestedLimit);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        id: 'prod-uuid-1',
        name: 'Zapatillas Deportivas Pro',
        slug: 'zapatillas-deportivas-pro',
        price: 120,
        originalPrice: null,
        discountPercentage: null,
        mainImageUrl: expect.stringContaining(
          '/uploads/products/zapatillas-pro.webp',
        ),
        badge: 'MÁS VENDIDO',
      });
    });
  });

  describe('Test 2 (Novedades)', () => {
    it('debe ordenar por la fecha de ingreso en inventario de forma descendente y limitar los resultados', async () => {
      const mockRawResults = [
        {
          id: 'prod-uuid-2',
          name: 'Camisa Lino Premium',
          salePrice: '65.50',
          discount: null,
          discountStartsAt: null,
          discountEndsAt: null,
          productImageUrl: null,
          inventoryImageUrl: 'https://cdn.enterprise.com/camisa-lino.webp',
          inventoryCreatedAt: '2026-09-20T10:00:00Z',
        },
      ];
      mockQueryBuilder.getRawMany.mockResolvedValue(mockRawResults);

      const requestedLimit = 10;
      const result = await service.getNewArrivals(requestedLimit);

      expect(dataSource.createQueryBuilder).toHaveBeenCalledTimes(1);
      expect(mockQueryBuilder.from).toHaveBeenCalledWith(Product, 'p');
      expect(mockQueryBuilder.innerJoin).toHaveBeenCalledWith(
        Inventory,
        'inv',
        'inv.id = p.inventory_id',
      );

      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'p.deleted_at IS NULL',
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.status = :activeStatus',
        { activeStatus: ProductStatus.ACTIVE },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.is_published = :isPublished',
        { isPublished: true },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'inv.status != :outOfStock',
        { outOfStock: InventoryStatus.OUT_OF_STOCK },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        '(inv.stock - inv.reserved) > 0',
      );

      expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith(
        'inv.created_at',
        'DESC',
      );
      expect(mockQueryBuilder.addOrderBy).toHaveBeenCalledWith('p.id', 'ASC');
      expect(mockQueryBuilder.limit).toHaveBeenCalledWith(requestedLimit);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('prod-uuid-2');
      expect(result[0].slug).toBe('camisa-lino-premium');
      expect(result[0].price).toBe(65.5);
      expect(result[0].badge).toBe('NUEVO');
    });
  });

  describe('Test 3 (Ofertas)', () => {
    it('debe filtrar productos con discountPercentage > 0 respetando la vigencia activa y ordenar por mayor descuento', async () => {
      const mockRawResults = [
        {
          id: 'prod-uuid-3',
          name: 'Auriculares Noise Cancelling',
          salePrice: '200.00',
          discount: '25.00',
          discountStartsAt: new Date(Date.now() - 86400000).toISOString(),
          discountEndsAt: new Date(Date.now() + 86400000 * 30).toISOString(),
          productImageUrl: 'https://cdn.enterprise.com/headphones.webp',
          inventoryImageUrl: null,
        },
      ];
      mockQueryBuilder.getRawMany.mockResolvedValue(mockRawResults);

      const requestedLimit = 8;
      const result = await service.getOffers(requestedLimit);

      expect(dataSource.createQueryBuilder).toHaveBeenCalledTimes(1);
      expect(mockQueryBuilder.from).toHaveBeenCalledWith(Product, 'p');
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith('p.discount > 0');
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        '(p.discount_starts_at IS NULL OR p.discount_starts_at <= :now)',
        expect.any(Object),
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        '(p.discount_ends_at IS NULL OR p.discount_ends_at >= :now)',
        expect.any(Object),
      );

      expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith(
        'p.discount',
        'DESC',
      );
      expect(mockQueryBuilder.addOrderBy).toHaveBeenCalledWith('p.id', 'ASC');
      expect(mockQueryBuilder.limit).toHaveBeenCalledWith(requestedLimit);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        id: 'prod-uuid-3',
        name: 'Auriculares Noise Cancelling',
        slug: 'auriculares-noise-cancelling',
        price: 150,
        originalPrice: 200,
        discountPercentage: 25,
        mainImageUrl: 'https://cdn.enterprise.com/headphones.webp',
        badge: '-25%',
      });
    });
  });

  describe('Test 4 (Caso de datos vacíos / Subtarea 14)', () => {
    it('debe retornar un array vacío [] con éxito sin lanzar excepciones cuando no hay ventas', async () => {
      mockQueryBuilder.getRawMany.mockResolvedValue([]);

      const result = await service.getBestSellers();

      expect(result).toEqual([]);
      expect(Array.isArray(result)).toBe(true);
      expect(result).toHaveLength(0);
    });

    it('debe retornar un array vacío [] con éxito sin lanzar excepciones cuando no hay novedades', async () => {
      mockQueryBuilder.getRawMany.mockResolvedValue([]);

      const result = await service.getNewArrivals();

      expect(result).toEqual([]);
      expect(Array.isArray(result)).toBe(true);
      expect(result).toHaveLength(0);
    });

    it('debe retornar un array vacío [] con éxito sin lanzar excepciones cuando no hay ofertas', async () => {
      mockQueryBuilder.getRawMany.mockResolvedValue([]);

      const result = await service.getOffers();

      expect(result).toEqual([]);
      expect(Array.isArray(result)).toBe(true);
      expect(result).toHaveLength(0);
    });
  });

  describe('Test 5 (Prevención de N+1)', () => {
    it('debe resolver la consulta en una única ejecución del QueryBuilder sin llamadas subsecuentes por cada item', async () => {
      const mockMultipleItems = [
        {
          id: 'prod-1',
          name: 'Producto 1',
          salePrice: '10.00',
          totalSold: '10',
          productImageUrl: '/img1.webp',
        },
        {
          id: 'prod-2',
          name: 'Producto 2',
          salePrice: '20.00',
          totalSold: '20',
          productImageUrl: '/img2.webp',
        },
        {
          id: 'prod-3',
          name: 'Producto 3',
          salePrice: '30.00',
          totalSold: '30',
          productImageUrl: '/img3.webp',
        },
      ];
      mockQueryBuilder.getRawMany.mockResolvedValue(mockMultipleItems);

      const result = await service.getBestSellers(3);

      expect(dataSource.createQueryBuilder).toHaveBeenCalledTimes(1);
      expect(mockQueryBuilder.getRawMany).toHaveBeenCalledTimes(1);
      expect(result).toHaveLength(3);

      expect(result[0].id).toBe('prod-1');
      expect(result[1].id).toBe('prod-2');
      expect(result[2].id).toBe('prod-3');
    });

    it('getNewArrivals debe resolver las imágenes y relaciones en una única consulta sin bucles N+1', async () => {
      const mockMultipleItems = [
        {
          id: 'prod-1',
          name: 'Producto 1',
          salePrice: '10.00',
          productImageUrl: '/img1.webp',
          inventoryCreatedAt: '2026-09-25T00:00:00Z',
        },
        {
          id: 'prod-2',
          name: 'Producto 2',
          salePrice: '20.00',
          productImageUrl: '/img2.webp',
          inventoryCreatedAt: '2026-09-24T00:00:00Z',
        },
      ];
      mockQueryBuilder.getRawMany.mockResolvedValue(mockMultipleItems);

      const result = await service.getNewArrivals(2);

      expect(dataSource.createQueryBuilder).toHaveBeenCalledTimes(1);
      expect(mockQueryBuilder.getRawMany).toHaveBeenCalledTimes(1);
      expect(result).toHaveLength(2);
    });

    it('getOffers debe resolver las imágenes y precios en una única consulta sin bucles N+1', async () => {
      const mockMultipleItems = [
        {
          id: 'prod-1',
          name: 'Producto 1',
          salePrice: '100.00',
          discount: '10',
          productImageUrl: '/img1.webp',
        },
        {
          id: 'prod-2',
          name: 'Producto 2',
          salePrice: '200.00',
          discount: '20',
          productImageUrl: '/img2.webp',
        },
      ];
      mockQueryBuilder.getRawMany.mockResolvedValue(mockMultipleItems);

      const result = await service.getOffers(2);

      expect(dataSource.createQueryBuilder).toHaveBeenCalledTimes(1);
      expect(mockQueryBuilder.getRawMany).toHaveBeenCalledTimes(1);
      expect(result).toHaveLength(2);
    });
  });

  describe('BE-FIX/ALL-07: Consistencia de vigencia de ofertas y redondeo decimal', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('debe reflejar descuento activo y precio redondeado a 2 decimales cuando está dentro de vigencia', async () => {
      jest.setSystemTime(new Date('2026-11-21T18:00:00.000Z'));

      const rawProduct = {
        id: 'prod-uuid-promo',
        name: 'Camisa Lino',
        salePrice: '19.99',
        discount: '15.00',
        discountStartsAt: '2026-11-21T10:00:00.000Z',
        discountEndsAt: '2026-11-21T22:00:00.000Z',
        productImageUrl: '/uploads/camisa.webp',
        inventoryImageUrl: null,
      };

      mockQueryBuilder.getRawMany.mockResolvedValue([rawProduct]);

      const [card] = await service.getOffers(10);

      expect(card.price).toBe(16.99);
      expect(card.originalPrice).toBe(19.99);
      expect(card.discountPercentage).toBe(15);
      expect(card.badge).toBe('-15%');
    });

    it('debe restaurar precio base y omitir badge si la promoción es futura o ha expirado', async () => {
      jest.setSystemTime(new Date('2026-11-21T18:00:00.000Z'));

      const futureProduct = {
        id: 'prod-future',
        name: 'Gorra Future',
        salePrice: '30.00',
        discount: '20.00',
        discountStartsAt: '2026-11-22T00:00:00.000Z',
        discountEndsAt: '2026-11-25T00:00:00.000Z',
        productImageUrl: null,
        inventoryImageUrl: null,
      };

      const expiredProduct = {
        id: 'prod-expired',
        name: 'Gorra Expired',
        salePrice: '50.00',
        discount: '10.00',
        discountStartsAt: '2026-11-10T00:00:00.000Z',
        discountEndsAt: '2026-11-20T23:59:59.000Z',
        productImageUrl: null,
        inventoryImageUrl: null,
      };

      mockQueryBuilder.getRawMany.mockResolvedValue([
        futureProduct,
        expiredProduct,
      ]);

      const [cardFuture, cardExpired] = await service.getOffers(10);

      expect(cardFuture.price).toBe(30.0);
      expect(cardFuture.originalPrice).toBeNull();
      expect(cardFuture.discountPercentage).toBeNull();
      expect(cardFuture.badge).toBeNull();

      expect(cardExpired.price).toBe(50.0);
      expect(cardExpired.originalPrice).toBeNull();
      expect(cardExpired.discountPercentage).toBeNull();
      expect(cardExpired.badge).toBeNull();
    });

    it('debe respetar los bordes temporales exactos de discountStartsAt y discountEndsAt', async () => {
      const startsAt = '2026-11-21T15:00:00.000Z';
      const endsAt = '2026-11-21T20:00:00.000Z';

      const raw = {
        id: 'prod-boundary',
        name: 'Reloj Boundary',
        salePrice: '100.00',
        discount: '25.00',
        discountStartsAt: startsAt,
        discountEndsAt: endsAt,
        productImageUrl: null,
        inventoryImageUrl: null,
      };

      mockQueryBuilder.getRawMany.mockResolvedValue([raw]);

      // 1 ms antes del inicio: inactiva
      jest.setSystemTime(new Date('2026-11-21T14:59:59.999Z'));
      const [cardBefore] = await service.getOffers(1);
      expect(cardBefore.price).toBe(100.0);
      expect(cardBefore.discountPercentage).toBeNull();

      // Exactamente en el inicio: activa
      jest.setSystemTime(new Date('2026-11-21T15:00:00.000Z'));
      const [cardStart] = await service.getOffers(1);
      expect(cardStart.price).toBe(75.0);
      expect(cardStart.discountPercentage).toBe(25);

      // Exactamente en el fin: activa
      jest.setSystemTime(new Date('2026-11-21T20:00:00.000Z'));
      const [cardEnd] = await service.getOffers(1);
      expect(cardEnd.price).toBe(75.0);
      expect(cardEnd.discountPercentage).toBe(25);

      // 1 ms después del fin: inactiva
      jest.setSystemTime(new Date('2026-11-21T20:00:00.001Z'));
      const [cardAfter] = await service.getOffers(1);
      expect(cardAfter.price).toBe(100.0);
      expect(cardAfter.discountPercentage).toBeNull();
    });
  });
});
