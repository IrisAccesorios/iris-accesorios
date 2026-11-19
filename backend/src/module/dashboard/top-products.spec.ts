import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { TopProductsRepository } from './repositories/top-products.repository';
import { TopProductsService } from './services/top-products.service';
import { DashboardPeriodService } from './services/dashboard-period.service';
import { DashboardService } from './services/dashboard.service';
import { DashboardRepository } from './repositories/dashboard.repository';
import { PeriodService } from './services/period.service';
import { DashboardController, AuthenticatedUser } from './dashboard.controller';
import { TopProductsQueryDto } from './dto/top-products-query.dto';
import { TopProductsResponseDto } from './dto/top-products-response.dto';
import { DashboardPeriodEnum } from './enums/dashboard.enums';
import { ForbiddenException } from '@nestjs/common';

describe('Top Products Performance & Commercial Ranking Suite (GET /dashboard/top-products)', () => {
  let controller: DashboardController;
  let queryMock: jest.Mock;

  const adminUser: AuthenticatedUser = {
    userId: 'admin-lead-uuid',
    email: 'qa.lead@enterprise.com',
    roles: ['ADMIN'],
    rol: 'ADMIN',
    permissions: ['dashboard:read'],
    branchId: null,
  };

  const branchUser: AuthenticatedUser = {
    userId: 'manager-sucursal-uuid',
    email: 'manager.branch@enterprise.com',
    roles: ['GERENTE_SUCURSAL'],
    rol: 'GERENTE_SUCURSAL',
    permissions: ['dashboard:read'],
    branchId: 'branch-assigned-1111-1111-1111',
  };

  beforeEach(async () => {
    queryMock = jest.fn();

    const mockDataSource = {
      query: queryMock,
    };

    const mockDashboardRepo = {
      getRevenueMetrics: jest.fn().mockResolvedValue({
        revenue: 25000,
        salesCount: 120,
      }),
      getInventoryAlertMetrics: jest.fn().mockResolvedValue({
        greenStockCount: 40,
        yellowStockCount: 8,
        redStockCount: 3,
        totalValuation: 28000,
      }),
      getCustomerRetentionMetrics: jest.fn().mockResolvedValue({
        oneTimeBuyers: 55,
        recurrentBuyers: 35,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        PeriodService,
        DashboardPeriodService,
        TopProductsService,
        TopProductsRepository,
        DashboardService,
        {
          provide: DashboardRepository,
          useValue: mockDashboardRepo,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    controller = module.get<DashboardController>(DashboardController);
  });

  describe('Escenario A: Empate en netQuantity entre dos productos (Desempate Determinista)', () => {
    it('debe desempatar primero por netSales DESC cuando netQuantity es idéntico', async () => {
      // Dos productos con exactamente 50 unidades vendidas, pero diferente facturación neta
      queryMock.mockResolvedValue([
        {
          productId: 'prod-uuid-premium',
          productName: 'Monitor 4K UltraWide',
          sku: 'SKU-MON-4K',
          unitsSold: 50,
          netSales: '25000.00',
          currentStock: 12,
        },
        {
          productId: 'prod-uuid-standard',
          productName: 'Monitor 1080p Básico',
          sku: 'SKU-MON-FHD',
          unitsSold: 50,
          netSales: '7500.00',
          currentStock: 30,
        },
      ]);

      const query: TopProductsQueryDto = {
        startDate: '2026-10-01',
        endDate: '2026-10-15',
        limit: 5,
      };

      const response = (await controller.getTopProducts(
        query,
        adminUser,
      )) as TopProductsResponseDto;

      expect(response.products.length).toBe(2);
      expect(response.products[0].productId).toBe('prod-uuid-premium');
      expect(response.products[0].unitsSold).toBe(50);
      expect(response.products[0].netSales).toBe('25000.00');

      expect(response.products[1].productId).toBe('prod-uuid-standard');
      expect(response.products[1].unitsSold).toBe(50);
      expect(response.products[1].netSales).toBe('7500.00');

      // Verificación de orden determinista
      expect(
        Number(response.products[0].revenueGenerated) >
          Number(response.products[1].revenueGenerated),
      ).toBe(true);
    });

    it('debe desempatar por productId ASC cuando netQuantity y netSales son estrictamente iguales', async () => {
      // Mismas unidades (30) y misma facturación ($3,000.00)
      queryMock.mockResolvedValue([
        {
          productId: '00000000-0000-0000-0000-000000000001',
          productName: 'Producto Alpha',
          sku: 'SKU-ALPHA',
          unitsSold: 30,
          netSales: '3000.00',
          currentStock: 10,
        },
        {
          productId: '00000000-0000-0000-0000-000000000002',
          productName: 'Producto Beta',
          sku: 'SKU-BETA',
          unitsSold: 30,
          netSales: '3000.00',
          currentStock: 15,
        },
      ]);

      const query: TopProductsQueryDto = {
        period: DashboardPeriodEnum.MONTH,
      };

      const response = (await controller.getTopProducts(
        query,
        adminUser,
      )) as TopProductsResponseDto;

      expect(response.products.length).toBe(2);
      expect(response.products[0].productId).toBe(
        '00000000-0000-0000-0000-000000000001',
      );
      expect(response.products[1].productId).toBe(
        '00000000-0000-0000-0000-000000000002',
      );
      expect(
        response.products[0].productId < response.products[1].productId,
      ).toBe(true);
    });

    it('la consulta SQL CTE del repositorio debe exigir ORDER BY net_quantity DESC, net_sales DESC, product_id ASC', () => {
      const sql = TopProductsRepository.TOP_PRODUCTS_CTE_SQL;
      expect(sql).toContain('pna.net_quantity DESC');
      expect(sql).toContain('pna.net_sales DESC');
      expect(sql).toContain('pna.product_id ASC');
    });
  });

  describe('Escenario B: Producto con Devoluciones Parciales y Totales', () => {
    it('debe deducir exactamente las cantidades y montos devueltos en netQuantity y netSales', async () => {
      // Simulación de respuesta CTE que consolida captured menos refunded:
      // Producto 1: 100 capturadas ($10,000) - 20 reembolsadas ($2,000) = 80 netas ($8,000)
      // Producto 2 (Totalmente reembolsado): 10 capturadas - 10 reembolsadas = 0 netas (filtrado por WHERE > 0 en CTE)
      queryMock.mockResolvedValue([
        {
          productId: 'prod-uuid-partial-refund',
          productName: 'Cafetera Espresso Barista',
          sku: 'SKU-COF-01',
          unitsSold: 80,
          netSales: '8000.00',
          currentStock: 25,
        },
      ]);

      const query: TopProductsQueryDto = {
        startDate: '2026-10-01',
        endDate: '2026-10-31',
      };

      const response = (await controller.getTopProducts(
        query,
        adminUser,
      )) as TopProductsResponseDto;

      expect(response.products.length).toBe(1);
      const prod = response.products[0];
      expect(prod.productId).toBe('prod-uuid-partial-refund');
      expect(prod.unitsSold).toBe(80);
      expect(prod.netQuantity).toBe(80);
      expect(prod.netSales).toBe('8000.00');
      expect(prod.revenueGenerated).toBe(8000.0);
      expect(response.summary.totalUnitsSold).toBe(80);
      expect(response.summary.totalNetSales).toBe('8000.00');
    });

    it('la cláusula CTE debe contemplar deducción explícita de reembolsos acreditados', () => {
      const sql = TopProductsRepository.TOP_PRODUCTS_CTE_SQL;
      expect(sql).toContain('refunded_orders_cte AS (');
      expect(sql).toContain(
        '(ci.captured_quantity - COALESCE(ri.refunded_quantity, 0)) AS net_quantity',
      );
      expect(sql).toContain(
        '(ci.captured_sales - COALESCE(ri.refunded_sales, 0)) AS net_sales',
      );
      expect(sql).toContain(
        'WHERE (ci.captured_quantity - COALESCE(ri.refunded_quantity, 0)) > 0',
      );
    });
  });

  describe('Escenario C: Producto Renombrado o con Cambio de SKU Histórico (Consolidación POL-CAT-02/03)', () => {
    it('debe unificar bajo el mismo productId todas las ventas y mostrar el nombre consolidado vivo sin duplicar filas', async () => {
      // Ambas versiones de SKU / nombres se consolidan en PostgreSQL bajo el productId inmutable
      queryMock.mockResolvedValue([
        {
          productId: 'prod-uuid-rebranded',
          productName: 'Audífonos Inalámbricos Pro Max', // Nombre actual en catálogo
          sku: 'SKU-HEAD-V2', // Último SKU snapshot
          unitsSold: 120, // 50 vendidas con nombre viejo + 70 con nombre nuevo
          netSales: '14400.00',
          currentStock: 60,
        },
      ]);

      const query: TopProductsQueryDto = {
        startDate: '2026-09-01',
        endDate: '2026-10-31',
      };

      const response = (await controller.getTopProducts(
        query,
        adminUser,
      )) as TopProductsResponseDto;

      expect(response.products.length).toBe(1);
      expect(response.products[0].productId).toBe('prod-uuid-rebranded');
      expect(response.products[0].productName).toBe(
        'Audífonos Inalámbricos Pro Max',
      );
      expect(response.products[0].unitsSold).toBe(120);
      expect(response.products[0].netSales).toBe('14400.00');
    });

    it('el SQL debe usar la columna física productId y conservar el alias product_id', () => {
      const sql = TopProductsRepository.TOP_PRODUCTS_CTE_SQL;
      expect(sql).toContain('GROUP BY oi."productId"');
      expect(sql).toContain('oi."productId" AS product_id');
      expect(sql).toContain('oi."orderId"');
      expect(sql).not.toContain('oi.product_id');
      expect(sql).not.toContain('oi.order_id');
      expect(sql).toContain(
        'COALESCE(p.commercial_name, pna.sku, \'Producto No Identificado\') AS "productName"',
      );
    });
  });

  describe('Escenario D: Producto Eliminado Lógicamente (Soft-Delete POL-CAT-04)', () => {
    it('debe mantener las ventas históricas del producto descatalogado y reportar currentStock: 0', async () => {
      // Producto eliminado el día 20 pero con 65 ventas antes de ser dado de baja
      queryMock.mockResolvedValue([
        {
          productId: 'prod-uuid-soft-deleted',
          productName: 'Edición Limitada Coleccionable',
          sku: 'SKU-ED-LIM',
          unitsSold: 65,
          netSales: '9750.00',
          currentStock: 0, // Stock activo forzado a 0 por soft-delete
        },
      ]);

      const query: TopProductsQueryDto = {
        period: DashboardPeriodEnum.MONTH,
      };

      const response = (await controller.getTopProducts(
        query,
        adminUser,
      )) as TopProductsResponseDto;

      expect(response.products.length).toBe(1);
      const deletedProd = response.products[0];
      expect(deletedProd.productId).toBe('prod-uuid-soft-deleted');
      expect(deletedProd.unitsSold).toBe(65);
      expect(deletedProd.currentStock).toBe(0);
      expect(deletedProd.netSales).toBe('9750.00');
    });

    it('el SQL no debe filtrar por deleted_at IS NULL en el histórico y debe forzar stock a 0 si deleted_at no es nulo', () => {
      const sql = TopProductsRepository.TOP_PRODUCTS_CTE_SQL;
      // Unión izquierda permite traer productos soft-deleted
      expect(sql).toContain('LEFT JOIN products p ON p.id = pna.product_id');
      // Forzado de stock a 0 cuando el producto está eliminado lógicamente
      expect(sql).toContain('WHEN p.deleted_at IS NOT NULL THEN 0');
    });
  });

  describe('Escenario E: Venta con Productos y Renglones SERVICE (Exclusión Estricta POL-CAT-01)', () => {
    it('la consulta debe excluir totalmente fletes, garantías y renglones de servicio del ranking', async () => {
      // En la base de datos se facturaron Laptops ($1,200) y Servicio de Envío Flete ($25 SKU SERV-ENVIO).
      // El CTE devuelve únicamente la mercancía física
      queryMock.mockResolvedValue([
        {
          productId: 'prod-uuid-laptop',
          productName: 'Laptop Workstation 16',
          sku: 'SKU-WORK-16',
          unitsSold: 10,
          netSales: '12000.00',
          currentStock: 5,
        },
      ]);

      const query: TopProductsQueryDto = {
        period: DashboardPeriodEnum.MONTH,
      };

      const response = (await controller.getTopProducts(
        query,
        adminUser,
      )) as TopProductsResponseDto;

      expect(response.products.length).toBe(1);
      expect(response.products[0].productId).toBe('prod-uuid-laptop');
      expect(response.products.some((p) => p.sku?.startsWith('SERV-'))).toBe(
        false,
      );
      expect(
        response.products.some((p) =>
          p.productName.toLowerCase().includes('flete'),
        ),
      ).toBe(false);
    });

    it('el SQL debe aplicar el filtro canónico de exclusión de servicios POL-CAT-01 usando kind', () => {
      const sql = TopProductsRepository.TOP_PRODUCTS_CTE_SQL;
      expect(sql).toContain("COALESCE(oi.kind, 'PRODUCT') = 'PRODUCT'");
      expect(sql).toContain(
        "NOT (COALESCE(oi.sku, '') ILIKE 'SERV-%' OR COALESCE(oi.sku, '') ILIKE 'SRV-%')",
      );
    });
  });

  describe('Control de Aislamiento Territorial por Sucursal (RBAC Multi-tenancy Scoping)', () => {
    it('debe inyectar la sucursal del usuario operativo si este omite branchId en la query', async () => {
      queryMock.mockResolvedValue([]);

      const query: TopProductsQueryDto = {
        period: DashboardPeriodEnum.MONTH,
      };

      await controller.getTopProducts(query, branchUser);

      // El controlador debió inyectar la sucursal asignada
      expect(query.branchId).toBe('branch-assigned-1111-1111-1111');
      // Verificamos que el query parameter enviado a PostgreSQL contenga la sucursal
      expect(queryMock).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining(['branch-assigned-1111-1111-1111']),
      );
    });

    it('debe lanzar HTTP 403 Forbidden si el usuario intenta consultar una sucursal no autorizada', async () => {
      const query: TopProductsQueryDto = {
        period: DashboardPeriodEnum.MONTH,
        branchId: 'otra-sucursal-ajena-uuid',
      };

      await expect(
        controller.getTopProducts(query, branchUser),
      ).rejects.toThrow(ForbiddenException);

      expect(queryMock).not.toHaveBeenCalled();
    });
  });

  describe('Manejo de Períodos Vacíos (Zero Sales Handling)', () => {
    it('debe responder con isPeriodEmpty: true, arreglo products vacío y total 0.00 sin errores', async () => {
      queryMock.mockResolvedValue([]);

      const query: TopProductsQueryDto = {
        startDate: '2026-01-01',
        endDate: '2026-01-02',
      };

      const response = (await controller.getTopProducts(
        query,
        adminUser,
      )) as TopProductsResponseDto;

      expect(response.isPeriodEmpty).toBe(true);
      expect(response.products).toEqual([]);
      expect(response.summary.totalUnitsSold).toBe(0);
      expect(response.summary.totalNetSales).toBe('0.00');
      expect(response.summary.productsCount).toBe(0);
    });
  });
});
