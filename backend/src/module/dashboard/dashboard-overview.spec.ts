import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { DashboardController, AuthenticatedUser } from './dashboard.controller';
import { DashboardOverviewService } from './services/dashboard-overview.service';
import { DashboardPeriodService } from './services/dashboard-period.service';
import { ComparisonPeriodService } from './services/comparison-period.service';
import { DashboardSummaryRepository } from './repositories/dashboard-summary.repository';
import { SalesOverTimeRepository } from './repositories/sales-over-time.repository';
import { InventoryStatusRepository } from './repositories/inventory-status.repository';
import { TopProductsRepository } from './repositories/top-products.repository';
import { CustomerRetentionRepository } from './repositories/customer-retention.repository';
import { SalesChannelsRepository } from './repositories/sales-channels.repository';
import { DashboardService } from './services/dashboard.service';
import { TopProductsService } from './services/top-products.service';
import { SalesChannelsService } from './services/sales-channels.service';
import { InventoryStatusService } from './services/inventory-status.service';
import { GetDashboardQueryDto } from './dto/get-dashboard-query.dto';
import { DashboardPeriodEnum } from './enums/dashboard.enums';
import { DATE_PROVIDER, FixedDateProvider } from './providers/date.provider';

describe('DashboardOverview Automated Integration & Reactive Parity Suite (dashboard-overview.spec.ts)', () => {
  let controller: DashboardController;

  let mockSummaryRepo: jest.Mocked<Partial<DashboardSummaryRepository>>;
  let mockSalesOverTimeRepo: jest.Mocked<Partial<SalesOverTimeRepository>>;
  let mockInventoryRepo: jest.Mocked<Partial<InventoryStatusRepository>>;
  let mockTopProductsRepo: jest.Mocked<Partial<TopProductsRepository>>;
  let mockRetentionRepo: jest.Mocked<Partial<CustomerRetentionRepository>>;
  let mockChannelsRepo: jest.Mocked<Partial<SalesChannelsRepository>>;

  const adminUser: AuthenticatedUser = {
    userId: 'admin-lead-uuid',
    email: 'admin.lead@enterprise.com',
    roles: ['ADMIN'],
    permissions: ['dashboard:read'],
  };

  // Datos simulados para MONTH
  const monthData = {
    revenue: '15000.00',
    salesCount: 150,
    onlineRevenue: '10500.00',
    onlineCount: 105,
    posRevenue: '4500.00',
    posCount: 45,
    topProductSold: 45,
    topProductRevenue: 4500.0,
    oneTimeBuyers: 80,
    recurrentBuyers: 50,
  };

  // Datos simulados para TODAY
  const todayData = {
    revenue: '1200.00',
    salesCount: 12,
    onlineRevenue: '800.00',
    onlineCount: 8,
    posRevenue: '400.00',
    posCount: 4,
    topProductSold: 5,
    topProductRevenue: 500.0,
    oneTimeBuyers: 8,
    recurrentBuyers: 4,
  };

  beforeEach(async () => {
    mockSummaryRepo = {
      getFinancialSummary: jest.fn().mockImplementation((opts: any) => {
        const isToday =
          opts.endUtcExclusive.getTime() - opts.startUtc.getTime() <=
            86400000 || opts.startUtc.toISOString().includes('2026-10-15');
        const data = isToday ? todayData : monthData;
        return Promise.resolve({
          salesCount: data.salesCount,
          collectedGross: data.revenue,
          refunds: '0.00',
          discounts: '0.00',
          deliveryCosts: '0.00',
          tax: '172.50',
          netRevenue: data.revenue,
          refundsCount: 0,
          baseCurrency: 'USD',
          taxRegime: 'TAX_INCLUDED' as any,
          taxRate: '0.1300',
          isReconciled: true,
          isPeriodEmpty: false,
        });
      }),
    };

    mockSalesOverTimeRepo = {
      getSalesOverTime: jest.fn().mockImplementation((opts: any) => {
        const isToday =
          opts.endUtcExclusive.getTime() - opts.startUtc.getTime() <=
            86400000 || opts.startUtc.toISOString().includes('2026-10-15');
        const data = isToday ? todayData : monthData;
        return Promise.resolve({
          granularity: opts.granularity,
          timezone: 'America/El_Salvador',
          totalRevenue: parseFloat(data.revenue),
          totalSalesCount: data.salesCount,
          points: [
            {
              index: 0,
              bucket: isToday ? '10:00' : 'Semana 1',
              label: isToday ? '10:00 AM' : '01 Oct - 07 Oct',
              startUtc: opts.startUtc.toISOString(),
              endUtcExclusive: opts.endUtcExclusive.toISOString(),
              revenue: parseFloat(data.revenue),
              salesCount: data.salesCount,
              averageTicket: 100.0,
              isPartial: false,
              daysCount: isToday ? 0 : 7,
            },
          ],
        });
      }),
    };

    mockInventoryRepo = {
      getInventoryStatus: jest.fn().mockResolvedValue({
        greenStockCount: 65,
        yellowStockCount: 15,
        redStockCount: 5,
        totalValuation: 48500.0,
        totalValuationFormatted: '$48,500.00',
        totalItemsCount: 85,
        thresholds: { greenMin: 31, yellowMin: 11, yellowMax: 30, redMax: 10 },
        snapshotAsOf: '2026-10-15T22:30:00.000Z',
        metadata: {
          snapshotAsOf: '2026-10-15T22:30:00.000Z',
          isRealTimeSnapshot: true,
          branchId: null,
          evaluationRule: 'US-53',
          zeroPiiCertified: true,
          disclaimer: 'Live stock',
        },
      }),
      getPaginatedInventoryItems: jest.fn().mockResolvedValue([
        {
          productId: 'prod-uuid-1',
          sku: 'SKU-HAMMER',
          name: 'Martillo Profesional',
          branchId: 'b1',
          onHand: 50,
          reserved: 5,
          available: 45,
          status: 'HEALTHY',
        },
      ]),
    };

    mockTopProductsRepo = {
      getTopProducts: jest.fn().mockImplementation((opts: any) => {
        const isToday =
          opts.endUtcExclusive.getTime() - opts.startUtc.getTime() <=
            86400000 || opts.startUtc.toISOString().includes('2026-10-15');
        const data = isToday ? todayData : monthData;
        return Promise.resolve([
          {
            productId: 'p-drill-1',
            productName: 'Taladro Industrial',
            name: 'Taladro Industrial',
            sku: 'SKU-DRILL',
            unitsSold: data.topProductSold,
            netQuantity: data.topProductSold,
            netSales: data.topProductRevenue.toFixed(2),
            revenueGenerated: data.topProductRevenue,
            currentStock: 45,
            contributionPercentage: 30.0,
          },
        ]);
      }),
      toTopProductItemDtos: jest.fn().mockImplementation((prods) =>
        prods.map((p: any) => ({
          productId: p.productId,
          name: p.productName,
          sku: p.sku,
          netQuantity: p.unitsSold,
          revenueGenerated: p.revenueGenerated,
          currentStock: p.currentStock,
        })),
      ),
    };

    mockRetentionRepo = {
      getCustomerRetention: jest.fn().mockImplementation((opts: any) => {
        const isToday =
          opts.endUtcExclusive.getTime() - opts.startUtc.getTime() <=
            86400000 || opts.startUtc.toISOString().includes('2026-10-15');
        const data = isToday ? todayData : monthData;
        const total = data.oneTimeBuyers + data.recurrentBuyers;
        return Promise.resolve({
          uniquePurchaseCustomers: data.oneTimeBuyers,
          repeatCustomers: data.recurrentBuyers,
          totalIdentifiedCustomers: total,
          uniquePurchaseRate: (data.oneTimeBuyers / total) * 100,
          repeatCustomerRate: (data.recurrentBuyers / total) * 100,
          uniquePurchaseRateFormatted: `${((data.oneTimeBuyers / total) * 100).toFixed(2)}%`,
          repeatCustomerRateFormatted: `${((data.recurrentBuyers / total) * 100).toFixed(2)}%`,
          anonymousSales: {
            orderCount: 2,
            totalRevenue: '100.00',
            percentageOfTotalOrders: 1.5,
            percentageOfTotalRevenue: 1.0,
            percentageOfTotalOrdersFormatted: '1.50%',
            percentageOfTotalRevenueFormatted: '1.00%',
          },
          periodTotals: {
            totalOrdersCount: data.salesCount,
            totalRevenue: data.revenue,
          },
          isPeriodEmpty: false,
        });
      }),
    };

    mockChannelsRepo = {
      getSalesChannelsConsolidated: jest
        .fn()
        .mockImplementation((opts: any) => {
          const isToday =
            opts.endUtcExclusive.getTime() - opts.startUtc.getTime() <=
              86400000 || opts.startUtc.toISOString().includes('2026-10-15');
          const data = isToday ? todayData : monthData;
          return Promise.resolve({
            online: {
              channel: 'ONLINE',
              salesCount: data.onlineCount,
              grossRevenue: data.onlineRevenue,
              refunds: '0.00',
              netRevenue: data.onlineRevenue,
              refundsCount: 0,
              productRevenue: data.onlineRevenue,
              serviceRevenue: '0.00',
              physicalUnitsCount: data.onlineCount,
              serviceUnitsCount: 0,
              percentageOfTotal: 70.0,
            },
            pos: {
              channel: 'PHYSICAL',
              salesCount: data.posCount,
              grossRevenue: data.posRevenue,
              refunds: '0.00',
              netRevenue: data.posRevenue,
              refundsCount: 0,
              productRevenue: data.posRevenue,
              serviceRevenue: '0.00',
              physicalUnitsCount: data.posCount,
              serviceUnitsCount: 0,
              percentageOfTotal: 30.0,
            },
            unknown: {
              channel: 'UNKNOWN',
              salesCount: 0,
              grossRevenue: '0.00',
              refunds: '0.00',
              netRevenue: '0.00',
              refundsCount: 0,
              productRevenue: '0.00',
              serviceRevenue: '0.00',
              physicalUnitsCount: 0,
              serviceUnitsCount: 0,
              percentageOfTotal: 0.0,
            },
            totalNetRevenue: data.revenue,
            totalGrossRevenue: data.revenue,
            totalRefunds: '0.00',
            totalTransactionsCount: data.salesCount,
            baseCurrency: 'USD',
            isPeriodEmpty: false,
            isReconciled: true,
          });
        }),
      toSalesChannelsDto: jest.fn().mockImplementation((agg: any) => ({
        online: {
          revenue: parseFloat(String(agg.online.netRevenue)),
          salesCount: agg.online.salesCount,
          percentageOfTotal: agg.online.percentageOfTotal,
        },
        pos: {
          revenue: parseFloat(String(agg.pos.netRevenue)),
          salesCount: agg.pos.salesCount,
          percentageOfTotal: agg.pos.percentageOfTotal,
        },
        unknown: {
          revenue: parseFloat(String(agg.unknown.netRevenue)),
          salesCount: agg.unknown.salesCount,
          percentageOfTotal: agg.unknown.percentageOfTotal,
        },
      })),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        DashboardOverviewService,
        DashboardPeriodService,
        {
          provide: DATE_PROVIDER,
          useValue: new FixedDateProvider('2026-10-15T12:00:00.000Z'),
        },
        ComparisonPeriodService,
        TopProductsService,
        SalesChannelsService,
        InventoryStatusService,
        {
          provide: DashboardService,
          useValue: {
            getOverview: jest.fn(),
            getInventoryMetrics: jest.fn(),
            getCustomerRetentionMetrics: jest.fn(),
          },
        },
        { provide: DashboardSummaryRepository, useValue: mockSummaryRepo },
        { provide: SalesOverTimeRepository, useValue: mockSalesOverTimeRepo },
        { provide: InventoryStatusRepository, useValue: mockInventoryRepo },
        { provide: TopProductsRepository, useValue: mockTopProductsRepo },
        { provide: CustomerRetentionRepository, useValue: mockRetentionRepo },
        { provide: SalesChannelsRepository, useValue: mockChannelsRepo },
        {
          provide: DataSource,
          useValue: {
            isInitialized: false,
            createQueryRunner: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<DashboardController>(DashboardController);
  });

  describe('Escenario A: Petición exitosa del overview con datos completos', () => {
    it('debe retornar un payload consolidado completo con las 8 secciones canónicas', async () => {
      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
      };

      const result = await controller.getOverview(query, adminUser);

      // Verificación de estructura canónica
      expect(result).toHaveProperty('asOf');
      expect(result).toHaveProperty('period');
      expect(result).toHaveProperty('comparison');
      expect(result).toHaveProperty('summary');
      expect(result).toHaveProperty('ticketAverage');
      expect(result).toHaveProperty('salesOverTime');
      expect(result).toHaveProperty('inventory');
      expect(result).toHaveProperty('topProducts');
      expect(result).toHaveProperty('customerRetention');
      expect(result).toHaveProperty('salesChannels');
      expect(result).toHaveProperty('dataQuality');

      // Verificación de formato ISO en timestamps
      expect(new Date(result.asOf).toISOString()).toBe(result.asOf);
      expect(new Date(result.period.startDate).toISOString()).toBe(
        result.period.startDate,
      );
      expect(new Date(result.period.endDate).toISOString()).toBe(
        result.period.endDate,
      );

      // Verificación de métricas monetarias numéricas en DTO y cadenas en formateados
      expect(result.summary.totalRevenue.currentValue).toBe(15000.0);
      expect(result.summary.totalSalesCount.currentValue).toBe(150);
      expect(String(result.ticketAverage.currentValue)).toBe('100.00');
      expect(result.salesOverTime[0].formattedRevenue).toBe('$15000.00');

      // Certificación de Calidad y Cero-PII
      expect(result.dataQuality.zeroPiiCertified).toBe(true);
      expect(result.dataQuality.dataCompletenessScore).toBe(100);
      expect(result.dataQuality.warnings).toEqual([]);

      // Semáforo de inventario US-53
      expect(result.inventory.greenStockCount).toBe(65);
      expect(result.inventory.yellowStockCount).toBe(15);
      expect(result.inventory.redStockCount).toBe(5);
      expect(result.inventory.thresholds).toEqual({
        greenMin: 31,
        yellowMin: 11,
        yellowMax: 30,
        redMax: 10,
      });
    });
  });

  describe('Escenario B: Prueba de actualización reactiva (MONTH -> TODAY)', () => {
    it('debe actualizar íntegramente todo el payload sin contaminación de caché ni residuos del período anterior', async () => {
      // 1. Petición inicial con MONTH
      const monthQuery: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
      };
      const monthResult = await controller.getOverview(monthQuery, adminUser);

      expect(monthResult.summary.totalRevenue.currentValue).toBe(15000.0);
      expect(monthResult.summary.totalSalesCount.currentValue).toBe(150);
      expect(monthResult.salesChannels.online.revenue).toBe(10500.0);
      expect(monthResult.topProducts[0].netQuantity).toBe(45);
      expect(monthResult.customerRetention.totalActiveCustomers).toBe(130);

      // 2. Cambio inmediato a TODAY (Reactividad instantánea)
      const todayQuery: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.TODAY,
      };
      const todayResult = await controller.getOverview(todayQuery, adminUser);

      // 3. Confirmación de mutación total del payload sin residuo
      expect(todayResult.summary.totalRevenue.currentValue).toBe(1200.0);
      expect(todayResult.summary.totalSalesCount.currentValue).toBe(12);
      expect(todayResult.salesChannels.online.revenue).toBe(800.0);
      expect(todayResult.topProducts[0].netQuantity).toBe(5);
      expect(todayResult.customerRetention.totalActiveCustomers).toBe(12);

      // Verificación de que las fechas del período cambiaron efectivamente
      expect(todayResult.period.startDate).not.toBe(
        monthResult.period.startDate,
      );
      expect(todayResult.period.endDate).not.toBe(monthResult.period.endDate);

      // Verificación de coherencia del corte temporal
      expect(todayResult.asOf).toBeDefined();
    });
  });

  describe('Escenario C: Prueba de coherencia cruzada (Overview vs. Servicios Individuales)', () => {
    it('debe certificar paridad matemática exacta entre overview y los endpoints individuales', async () => {
      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
      };

      // Invocación concurrente de overview y micro-endpoints
      const [
        overview,
        summaryRes,
        salesTimeRes,
        inventoryRes,
        topProductsRes,
        salesChannelsRes,
      ] = await Promise.all([
        controller.getOverview(query, adminUser),
        controller.getSummary(query, adminUser),
        controller.getSalesOverTime(query, adminUser),
        controller.getInventoryStatus({ page: 1, pageSize: 20 }, adminUser),
        controller.getTopProducts(
          { period: DashboardPeriodEnum.MONTH, limit: 5 },
          adminUser,
        ),
        controller.getSalesChannels(query, adminUser),
      ]);

      // 1. Coherencia en Summary y Ticket Average
      expect(summaryRes.summary.totalRevenue.currentValue).toBe(
        overview.summary.totalRevenue.currentValue,
      );
      expect(summaryRes.summary.totalSalesCount.currentValue).toBe(
        overview.summary.totalSalesCount.currentValue,
      );
      expect(summaryRes.ticketAverage.currentValue).toBe(
        overview.ticketAverage.currentValue,
      );

      // 2. Coherencia en Serie Temporal (SalesOverTime)
      expect(salesTimeRes).toEqual(overview.salesOverTime);

      // 3. Coherencia en Semáforo de Inventario (Inventory US-53)
      expect(inventoryRes.summaryCounts.healthyCount).toBe(
        overview.inventory.greenStockCount,
      );
      expect(inventoryRes.summaryCounts.warningCount).toBe(
        overview.inventory.yellowStockCount,
      );
      expect(inventoryRes.summaryCounts.criticalCount).toBe(
        overview.inventory.redStockCount,
      );
      expect(inventoryRes.pagination.total).toBe(
        overview.inventory.pagination?.total,
      );

      // 4. Coherencia en Ranking de Productos (TopProducts)
      const topProductItem = Array.isArray(topProductsRes)
        ? topProductsRes[0]
        : (topProductsRes as any).products
          ? (topProductsRes as any).products[0]
          : (topProductsRes as any).items[0];
      expect(topProductItem.netQuantity).toBe(
        overview.topProducts[0].netQuantity,
      );
      expect(topProductItem.revenueGenerated).toBe(
        overview.topProducts[0].revenueGenerated,
      );

      // 5. Coherencia en Canales de Venta (SalesChannels)
      let expectedOnlineRevenue: number;
      if (Array.isArray((salesChannelsRes as any).channels)) {
        const found = (salesChannelsRes as any).channels.find(
          (c: any) => c.channel === 'ONLINE',
        );
        expectedOnlineRevenue = found ? found.revenueNumber : 0;
      } else if ((salesChannelsRes as any).online) {
        expectedOnlineRevenue = (salesChannelsRes as any).online.revenue;
      } else {
        expectedOnlineRevenue = 0;
      }

      expect(expectedOnlineRevenue).toBe(overview.salesChannels.online.revenue);
    });
  });
});
