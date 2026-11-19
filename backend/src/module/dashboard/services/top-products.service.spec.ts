import { Test, TestingModule } from '@nestjs/testing';
import { TopProductsService } from './top-products.service';
import {
  TopProductsRepository,
  TopProductAggregate,
} from '../repositories/top-products.repository';
import { DemandCategory } from '../dto/top-products-response.dto';

describe('TopProductsService - Métricas de Demanda y Transformación', () => {
  let service: TopProductsService;
  let repository: jest.Mocked<TopProductsRepository>;

  const mockAggregates: TopProductAggregate[] = [
    {
      productId: 'prod-uuid-1',
      productName: 'Laptop Pro 15',
      name: 'Laptop Pro 15',
      sku: 'SKU-LAP-01',
      unitsSold: 50,
      netQuantity: 50,
      netSales: '50000.00',
      revenueGenerated: 50000.0,
      currentStock: 20,
    },
    {
      productId: 'prod-uuid-2',
      productName: 'Teclado Mecánico',
      name: 'Teclado Mecánico',
      sku: 'SKU-KB-02',
      unitsSold: 30,
      netQuantity: 30,
      netSales: '3000.00',
      revenueGenerated: 3000.0,
      currentStock: 45,
    },
    {
      productId: 'prod-uuid-3',
      productName: 'Alfombrilla Gaming',
      name: 'Alfombrilla Gaming',
      sku: 'SKU-PAD-03',
      unitsSold: 20,
      netQuantity: 20,
      netSales: '400.00',
      revenueGenerated: 400.0,
      currentStock: 100,
    },
  ];

  beforeEach(async () => {
    const mockRepo = {
      getTopProducts: jest.fn().mockResolvedValue(mockAggregates),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TopProductsService,
        {
          provide: TopProductsRepository,
          useValue: mockRepo,
        },
      ],
    }).compile();

    service = module.get<TopProductsService>(TopProductsService);
    repository = module.get(TopProductsRepository);
  });

  it('debe calcular correctamente los porcentajes de volumen, ingresos y categorías de demanda', async () => {
    const result = await service.getTopProductsMetrics({
      startUtc: new Date('2026-10-01T00:00:00.000Z'),
      endUtcExclusive: new Date('2026-10-31T23:59:59.999Z'),
      limit: 5,
    });

    expect(result.summary.totalUnitsSold).toBe(100); // 50 + 30 + 20
    expect(result.summary.totalNetSales).toBe('53400.00'); // 50000 + 3000 + 400
    expect(result.summary.productsCount).toBe(3);
    expect(result.isPeriodEmpty).toBe(false);

    // Producto 1: 50 unidades de 100 = 50% => HIGH
    const p1 = result.products[0];
    expect(p1.productId).toBe('prod-uuid-1');
    expect(p1.volumeShare).toBe(50.0);
    expect(p1.volumeShareFormatted).toBe('50.00%');
    expect(p1.demandCategory).toBe(DemandCategory.HIGH);

    // Producto 2: 30 unidades de 100 = 30% => HIGH
    const p2 = result.products[1];
    expect(p2.volumeShare).toBe(30.0);
    expect(p2.volumeShareFormatted).toBe('30.00%');
    expect(p2.demandCategory).toBe(DemandCategory.HIGH);

    // Producto 3: 20 unidades de 100 = 20% => HIGH
    const p3 = result.products[2];
    expect(p3.volumeShare).toBe(20.0);
    expect(p3.volumeShareFormatted).toBe('20.00%');
    expect(p3.demandCategory).toBe(DemandCategory.HIGH);
  });

  it('debe clasificar MEDIUM y LOW cuando la distribución es dispersa', async () => {
    const dispersedAggregates: TopProductAggregate[] = [
      {
        productId: 'prod-uuid-10',
        productName: 'Item Top',
        name: 'Item Top',
        sku: 'SKU-10',
        unitsSold: 85,
        netQuantity: 85,
        netSales: '850.00',
        revenueGenerated: 850.0,
        currentStock: 10,
      },
      {
        productId: 'prod-uuid-11',
        productName: 'Item Medium',
        name: 'Item Medium',
        sku: 'SKU-11',
        unitsSold: 12,
        netQuantity: 12,
        netSales: '120.00',
        revenueGenerated: 120.0,
        currentStock: 10,
      },
      {
        productId: 'prod-uuid-12',
        productName: 'Item Low',
        name: 'Item Low',
        sku: 'SKU-12',
        unitsSold: 3,
        netQuantity: 3,
        netSales: '30.00',
        revenueGenerated: 30.0,
        currentStock: 10,
      },
    ];

    repository.getTopProducts.mockResolvedValueOnce(dispersedAggregates);

    const result = await service.getTopProductsMetrics({
      startUtc: new Date('2026-10-01T00:00:00.000Z'),
      endUtcExclusive: new Date('2026-10-31T23:59:59.999Z'),
    });

    expect(result.summary.totalUnitsSold).toBe(100); // 85 + 12 + 3
    expect(result.products[0].demandCategory).toBe(DemandCategory.HIGH); // 85%
    expect(result.products[1].demandCategory).toBe(DemandCategory.MEDIUM); // 12%
    expect(result.products[2].demandCategory).toBe(DemandCategory.LOW); // 3%
  });

  it('debe manejar períodos vacíos sin errores de división por cero', async () => {
    repository.getTopProducts.mockResolvedValueOnce([]);

    const result = await service.getTopProductsMetrics({
      startUtc: new Date('2026-10-01T00:00:00.000Z'),
      endUtcExclusive: new Date('2026-10-31T23:59:59.999Z'),
    });

    expect(result.products).toEqual([]);
    expect(result.isPeriodEmpty).toBe(true);
    expect(result.summary.totalUnitsSold).toBe(0);
    expect(result.summary.totalNetSales).toBe('0.00');
    expect(result.summary.productsCount).toBe(0);
  });

  it('debe convertir a TopProductItemDto[] para retrocompatibilidad con el overview', async () => {
    const result = await service.getTopProductsMetrics({
      startUtc: new Date('2026-10-01T00:00:00.000Z'),
      endUtcExclusive: new Date('2026-10-31T23:59:59.999Z'),
    });

    const overviewDtos = service.toTopProductItemDtos(result);
    expect(overviewDtos.length).toBe(3);
    expect(overviewDtos[0]).toEqual({
      productId: 'prod-uuid-1',
      productName: 'Laptop Pro 15',
      sku: 'SKU-LAP-01',
      unitsSold: 50,
      demand: 'HIGH',
      revenueGenerated: 50000.0,
      currentStock: 20,
    });
  });
});
