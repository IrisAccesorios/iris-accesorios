import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  TopProductsRepository,
  TopProductsQueryOptions,
  RawTopProductCteRow,
} from './top-products.repository';

describe('TopProductsRepository - Agregación de Catálogo y Ordenamiento Determinista', () => {
  let repository: TopProductsRepository;
  let mockDataSource: Partial<DataSource>;
  let queryMock: jest.Mock;

  beforeEach(() => {
    queryMock = jest.fn();
    mockDataSource = {
      query: queryMock,
    };
    repository = new TopProductsRepository(mockDataSource as DataSource);
  });

  it('usa el SKU histórico de order_items sin leer products.sku (columna inexistente)', () => {
    const sql = TopProductsRepository.TOP_PRODUCTS_CTE_SQL;
    expect(sql).toContain(
      "MAX(COALESCE(NULLIF(BTRIM(oi.sku), ''), 'SIN-SKU')) AS sample_sku",
    );
    expect(sql).not.toMatch(/\bp\.sku\b/i);
    expect(sql).not.toContain('LEFT JOIN products p ON p.id = oi."productId"');
  });

  describe('1. Formulación de Consulta CTE y Criterio de Ordenamiento Determinista', () => {
    it('debe formular la consulta SQL con CTEs preagregados y el ordenamiento determinista por netQuantity DESC, netSales DESC, productId ASC', async () => {
      const mockRows: RawTopProductCteRow[] = [
        {
          productId: '11111111-1111-1111-1111-111111111111',
          productName: 'Smartphone X Pro 128GB',
          sku: 'SKU-PHON-001',
          unitsSold: 45,
          netSales: '13455.00',
          currentStock: 38,
        },
        {
          productId: '22222222-2222-2222-2222-222222222222',
          productName: 'Audífonos Inalámbricos ANC',
          sku: 'SKU-AUDI-002',
          unitsSold: 30,
          netSales: '4500.00',
          currentStock: 15,
        },
      ];

      queryMock.mockResolvedValue(mockRows);

      const options: TopProductsQueryOptions = {
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-31T23:59:59.999Z'),
        branchId: 'branch-uuid-01',
        baseCurrency: 'USD',
        limit: 10,
      };

      const results = await repository.getTopProducts(options);

      expect(queryMock).toHaveBeenCalledTimes(1);
      const [sql, params] = queryMock.mock.calls[0];

      // Verificación de CTEs indispensables para evitar explosión cartesiana
      expect(sql).toContain('WITH captured_orders_cte AS');
      expect(sql).toContain('refunded_orders_cte AS');
      expect(sql).toContain('captured_items_cte AS');
      expect(sql).toContain('refunded_items_cte AS');
      expect(sql).toContain('product_net_aggregates AS');
      expect(sql).toContain('stock_per_product AS');

      // Verificación de exclusión de servicios utilizando kind como criterio primario
      expect(sql).toContain("COALESCE(oi.kind, 'PRODUCT') = 'PRODUCT'");
      expect(sql).toContain(
        "NOT (COALESCE(oi.sku, '') ILIKE 'SERV-%' OR COALESCE(oi.sku, '') ILIKE 'SRV-%')",
      );

      // Verificación del criterio de ordenamiento determinista
      expect(sql).toContain(
        'ORDER BY \n  pna.net_quantity DESC,\n  pna.net_sales DESC,\n  pna.product_id ASC',
      );

      // Verificación de parámetros vinculados
      expect(params[0]).toEqual(options.startUtc);
      expect(params[1]).toEqual(options.endUtcExclusive);
      expect(params[2]).toBe('USD');
      expect(params[3]).toBe('branch-uuid-01');
      expect(params[4]).toBe(10);

      // Verificación de mapeo enriquecido
      expect(results).toHaveLength(2);
      expect(results[0].productId).toBe('11111111-1111-1111-1111-111111111111');
      expect(results[0].productName).toBe('Smartphone X Pro 128GB');
      expect(results[0].name).toBe('Smartphone X Pro 128GB');
      expect(results[0].sku).toBe('SKU-PHON-001');
      expect(results[0].unitsSold).toBe(45);
      expect(results[0].netQuantity).toBe(45);
      expect(results[0].netSales).toBe('13455.00');
      expect(results[0].revenueGenerated).toBe(13455.0);
      expect(results[0].currentStock).toBe(38);
      // Contribución: 13455 / (13455 + 4500) = 13455 / 17955 = 74.94%
      expect(results[0].contributionPercentage).toBe(74.94);
    });
  });

  describe('2. Manejo de Bajas Lógicas (Soft-Delete) y Stock Cero', () => {
    it('debe preservar las ventas de productos eliminados lógicamente reportando currentStock en 0', async () => {
      // Simula producto descatalogado (deleted_at IS NOT NULL) con ventas históricas
      const mockRows: RawTopProductCteRow[] = [
        {
          productId: 'deleted-prod-uuid-99',
          productName: 'Edición Especial Limitada 2026',
          sku: 'SKU-LTD-2026',
          unitsSold: 50,
          netSales: '5000.00',
          currentStock: 0, // Stock activo en 0 al estar dado de baja
        },
      ];

      queryMock.mockResolvedValue(mockRows);

      const options: TopProductsQueryOptions = {
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-15T00:00:00.000Z'),
      };

      const results = await repository.getTopProducts(options);

      expect(results).toHaveLength(1);
      expect(results[0].productId).toBe('deleted-prod-uuid-99');
      expect(results[0].productName).toBe('Edición Especial Limitada 2026');
      expect(results[0].unitsSold).toBe(50);
      expect(results[0].netSales).toBe('5000.00');
      expect(results[0].currentStock).toBe(0);
    });
  });

  describe('3. Resolución Determinista de Empates en Cantidades Vendidas', () => {
    it('debe ordenar por netSales cuando netQuantity empata, y por productId cuando ambos empatan', async () => {
      // 3 productos con exactamente 20 unidades vendidas
      const mockRows: RawTopProductCteRow[] = [
        {
          productId: 'prod-uuid-A',
          productName: 'Producto Premium ($200 c/u)',
          sku: 'SKU-PREM',
          unitsSold: 20,
          netSales: '4000.00', // Mayor ingreso desempata en 1er lugar
          currentStock: 50,
        },
        {
          productId: 'prod-uuid-B',
          productName: 'Producto Estándar B ($100 c/u)',
          sku: 'SKU-STD-B',
          unitsSold: 20,
          netSales: '2000.00', // Mismo ingreso que C, pero UUID A < B < C desempata
          currentStock: 30,
        },
        {
          productId: 'prod-uuid-C',
          productName: 'Producto Estándar C ($100 c/u)',
          sku: 'SKU-STD-C',
          unitsSold: 20,
          netSales: '2000.00',
          currentStock: 30,
        },
      ];

      queryMock.mockResolvedValue(mockRows);

      const options: TopProductsQueryOptions = {
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-31T00:00:00.000Z'),
      };

      const results = await repository.getTopProducts(options);

      expect(results[0].productId).toBe('prod-uuid-A');
      expect(results[0].unitsSold).toBe(20);
      expect(results[0].revenueGenerated).toBe(4000.0);

      expect(results[1].productId).toBe('prod-uuid-B');
      expect(results[1].revenueGenerated).toBe(2000.0);

      expect(results[2].productId).toBe('prod-uuid-C');
      expect(results[2].revenueGenerated).toBe(2000.0);
    });
  });

  describe('Clasificación de demanda en resumen consolidado', () => {
    it('devuelve HIGH >= 20%, MEDIUM >= 5% y LOW < 5% según unidades del ranking', () => {
      const makeItem = (unitsSold: number, productId: string) => ({
        productId,
        productName: productId,
        name: productId,
        sku: null,
        unitsSold,
        netQuantity: unitsSold,
        netSales: '1.00',
        revenueGenerated: 1,
        currentStock: 0,
      });
      const items = repository.toTopProductItemDtos([
        makeItem(71, 'a'),
        makeItem(20, 'b'),
        makeItem(5, 'c'),
        makeItem(4, 'd'),
      ]);
      expect(items.map((item) => item.demand)).toEqual([
        'HIGH',
        'HIGH',
        'MEDIUM',
        'LOW',
      ]);
    });
  });

  describe('4. Mapeo a TopProductItemDto y Protección Anti-DoS', () => {
    it('debe transformar los agregados al DTO TopProductItemDto[] sin fugar PII', async () => {
      queryMock.mockResolvedValue([
        {
          productId: 'prod-001',
          productName: 'Mouse Ergonómico',
          sku: 'SKU-MOUSE-01',
          unitsSold: 12,
          netSales: '600.00',
          currentStock: 45,
        },
      ]);

      const aggregates = await repository.getTopProducts({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-31T00:00:00.000Z'),
      });

      const dtos = repository.toTopProductItemDtos(aggregates);

      expect(dtos).toHaveLength(1);
      expect(dtos[0]).toEqual({
        productId: 'prod-001',
        productName: 'Mouse Ergonómico',
        sku: 'SKU-MOUSE-01',
        unitsSold: 12,
        demand: 'HIGH',
        revenueGenerated: 600.0,
        currentStock: 45,
      });
    });

    it('debe restringir el límite al tope máximo de 50 registros anti-DoS', async () => {
      queryMock.mockResolvedValue([]);

      await repository.getTopProducts({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-31T00:00:00.000Z'),
        limit: 500, // Intento de saturación con limit=500
      });

      expect(queryMock).toHaveBeenCalledTimes(1);
      const params = queryMock.mock.calls[0][1];
      expect(params[4]).toBe(50); // Se acota a MAX_LIMIT = 50
    });

    it('debe lanzar BadRequestException si startUtc >= endUtcExclusive', async () => {
      await expect(
        repository.getTopProducts({
          startUtc: new Date('2026-10-15T00:00:00.000Z'),
          endUtcExclusive: new Date('2026-10-10T00:00:00.000Z'),
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
