import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { DashboardOverviewService } from './dashboard-overview.service';
import { DashboardPeriodService } from './dashboard-period.service';
import { ComparisonPeriodService } from './comparison-period.service';
import { DashboardSummaryRepository } from '../repositories/dashboard-summary.repository';
import { SalesOverTimeRepository } from '../repositories/sales-over-time.repository';
import { InventoryStatusRepository } from '../repositories/inventory-status.repository';
import { TopProductsRepository } from '../repositories/top-products.repository';
import { CustomerRetentionRepository } from '../repositories/customer-retention.repository';
import { SalesChannelsRepository } from '../repositories/sales-channels.repository';
import {
  DashboardController,
  AuthenticatedUser,
} from '../dashboard.controller';
import { DashboardService } from './dashboard.service';
import { GetDashboardQueryDto } from '../dto/get-dashboard-query.dto';
import {
  DashboardPeriodEnum,
  DashboardGranularity,
  ComparisonType,
} from '../enums/dashboard.enums';
import { TopProductsService } from './top-products.service';
import { SalesChannelsService } from './sales-channels.service';
import { InventoryStatusService } from './inventory-status.service';

describe('Dashboard Performance & Cross-Endpoint Consistency Certification', () => {
  let overviewService: DashboardOverviewService;
  let controller: DashboardController;

  let mockSummaryRepo: jest.Mocked<Partial<DashboardSummaryRepository>>;
  let mockSalesOverTimeRepo: jest.Mocked<Partial<SalesOverTimeRepository>>;
  let mockInventoryRepo: jest.Mocked<Partial<InventoryStatusRepository>>;
  let mockTopProductsRepo: jest.Mocked<Partial<TopProductsRepository>>;
  let mockRetentionRepo: jest.Mocked<Partial<CustomerRetentionRepository>>;
  let mockChannelsRepo: jest.Mocked<Partial<SalesChannelsRepository>>;
  let mockPeriodService: jest.Mocked<Partial<DashboardPeriodService>>;
  let mockComparisonService: jest.Mocked<Partial<ComparisonPeriodService>>;

  const mockUser: AuthenticatedUser = {
    userId: 'u1',
    roles: ['ADMIN'],
    permissions: ['dashboard:read'],
  };

  const fixedStartUtc = new Date('2026-10-01T06:00:00.000Z');
  const fixedEndUtc = new Date('2026-11-01T06:00:00.000Z');
  const fixedAsOf = new Date('2026-10-15T12:00:00.000Z');

  beforeEach(async () => {
    mockPeriodService = {
      calculatePeriodWindow: jest.fn().mockReturnValue({
        period: DashboardPeriodEnum.MONTH,
        startUtc: fixedStartUtc,
        endUtcExclusive: fixedEndUtc,
        localStartDate: '2026-10-01',
        localEndDate: '2026-10-31',
        timezone: 'America/El_Salvador',
        asOf: fixedAsOf,
      }),
    };

    mockComparisonService = {
      createUnifiedTemporalContext: jest.fn().mockReturnValue({
        currentWindow: {
          period: DashboardPeriodEnum.MONTH,
          startUtc: fixedStartUtc,
          endUtcExclusive: fixedEndUtc,
          localStartDate: '2026-10-01',
          localEndDate: '2026-10-31',
          timezone: 'America/El_Salvador',
          asOf: fixedAsOf,
        },
        comparisonWindow: {
          type: ComparisonType.PREVIOUS_PERIOD,
          isAvailable: true,
          startUtc: new Date('2026-09-01T06:00:00.000Z'),
          endUtcExclusive: new Date('2026-10-01T06:00:00.000Z'),
          localStartDate: '2026-09-01',
          localEndDate: '2026-09-30',
        },
      }),
    };

    mockSummaryRepo = {
      getFinancialSummary: jest.fn().mockResolvedValue({
        salesCount: 100,
        collectedGross: '10000.00',
        refunds: '0.00',
        discounts: '0.00',
        deliveryCosts: '0.00',
        tax: '1150.44',
        netRevenue: '10000.00',
        refundsCount: 0,
        baseCurrency: 'USD',
        taxRegime: 'TAX_INCLUDED' as any,
        taxRate: '0.1300',
        isReconciled: true,
        isPeriodEmpty: false,
      }),
    };

    mockSalesOverTimeRepo = {
      getSalesOverTime: jest.fn().mockResolvedValue({
        granularity: DashboardGranularity.WEEK,
        timezone: 'America/El_Salvador',
        totalRevenue: 10000.0,
        totalSalesCount: 100,
        points: [
          {
            index: 0,
            bucket: 'Semana 1',
            label: '01 Oct - 07 Oct',
            startUtc: '2026-10-01T06:00:00.000Z',
            endUtcExclusive: '2026-10-08T06:00:00.000Z',
            revenue: 4000.0,
            salesCount: 40,
            averageTicket: 100.0,
            isPartial: false,
            daysCount: 7,
          },
          {
            index: 1,
            bucket: 'Semana 2',
            label: '08 Oct - 14 Oct',
            startUtc: '2026-10-08T06:00:00.000Z',
            endUtcExclusive: '2026-10-15T06:00:00.000Z',
            revenue: 6000.0,
            salesCount: 60,
            averageTicket: 100.0,
            isPartial: false,
            daysCount: 7,
          },
        ],
      }),
    };

    mockInventoryRepo = {
      getInventoryStatus: jest.fn().mockResolvedValue({
        greenStockCount: 50,
        yellowStockCount: 20,
        redStockCount: 5,
        totalValuation: 35000.0,
        totalValuationFormatted: '$35,000.00',
        totalItemsCount: 75,
        thresholds: { greenMin: 31, yellowMin: 11, yellowMax: 30, redMax: 10 },
        snapshotAsOf: fixedAsOf.toISOString(),
        metadata: {
          snapshotAsOf: fixedAsOf.toISOString(),
          isRealTimeSnapshot: true,
          branchId: null,
          evaluationRule: 'US-53',
          zeroPiiCertified: true,
          disclaimer: 'Live inventory state',
        },
      }),
      getPaginatedInventoryItems: jest.fn().mockResolvedValue([
        {
          productId: 'prod-1',
          sku: 'SKU-001',
          name: 'Taladro Percutor',
          branchId: 'b1',
          onHand: 45,
          reserved: 5,
          available: 40,
          status: 'HEALTHY',
        },
      ]),
    };

    mockTopProductsRepo = {
      getTopProducts: jest.fn().mockResolvedValue([
        {
          productId: 'p1',
          productName: 'Taladro Percutor',
          name: 'Taladro Percutor',
          sku: 'SKU-001',
          unitsSold: 30,
          netQuantity: 30,
          netSales: '3000.00',
          revenueGenerated: 3000.0,
          currentStock: 40,
          contributionPercentage: 30.0,
        },
      ]),
      toTopProductItemDtos: jest.fn().mockImplementation((arr) =>
        arr.map((p: any) => ({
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
      getCustomerRetention: jest.fn().mockResolvedValue({
        uniquePurchaseCustomers: 60,
        repeatCustomers: 40,
        totalIdentifiedCustomers: 100,
        uniquePurchaseRate: 60.0,
        repeatCustomerRate: 40.0,
        uniquePurchaseRateFormatted: '60.00%',
        repeatCustomerRateFormatted: '40.00%',
        anonymousSales: {
          orderCount: 10,
          totalRevenue: '500.00',
          percentageOfTotalOrders: 9.09,
          percentageOfTotalRevenue: 4.76,
          percentageOfTotalOrdersFormatted: '9.09%',
          percentageOfTotalRevenueFormatted: '4.76%',
        },
        periodTotals: { totalOrdersCount: 110, totalRevenue: '10500.00' },
        isPeriodEmpty: false,
      }),
    };

    mockChannelsRepo = {
      getSalesChannelsConsolidated: jest.fn().mockResolvedValue({
        online: {
          channel: 'ONLINE',
          salesCount: 70,
          grossRevenue: '7000.00',
          refunds: '0.00',
          netRevenue: '7000.00',
          refundsCount: 0,
          productRevenue: '7000.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 70,
          serviceUnitsCount: 0,
          percentageOfTotal: 70.0,
        },
        pos: {
          channel: 'PHYSICAL',
          salesCount: 30,
          grossRevenue: '3000.00',
          refunds: '0.00',
          netRevenue: '3000.00',
          refundsCount: 0,
          productRevenue: '3000.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 30,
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
        totalNetRevenue: '10000.00',
        totalGrossRevenue: '10000.00',
        totalRefunds: '0.00',
        totalTransactionsCount: 100,
        baseCurrency: 'USD',
        isPeriodEmpty: false,
        isReconciled: true,
      }),
      toSalesChannelsDto: jest.fn().mockReturnValue({
        online: { revenue: 7000.0, salesCount: 70, percentageOfTotal: 70.0 },
        pos: { revenue: 3000.0, salesCount: 30, percentageOfTotal: 30.0 },
        unknown: { revenue: 0.0, salesCount: 0, percentageOfTotal: 0.0 },
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        DashboardOverviewService,
        {
          provide: DashboardService,
          useValue: {
            getOverview: jest.fn(),
            getInventoryMetrics: jest.fn(),
            getCustomerRetentionMetrics: jest.fn(),
          },
        },
        {
          provide: TopProductsService,
          useClass: TopProductsService,
        },
        {
          provide: SalesChannelsService,
          useClass: SalesChannelsService,
        },
        {
          provide: InventoryStatusService,
          useClass: InventoryStatusService,
        },
        { provide: DashboardPeriodService, useValue: mockPeriodService },
        { provide: ComparisonPeriodService, useValue: mockComparisonService },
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

    overviewService = module.get<DashboardOverviewService>(
      DashboardOverviewService,
    );
    controller = module.get<DashboardController>(DashboardController);
  });

  describe('1. Optimización de Rendimiento & Certificación de CTEs (Cero N+1)', () => {
    it('debe certificar que DashboardSummaryRepository utiliza CTEs parametrizadas nativas', () => {
      expect(DashboardSummaryRepository.SUMMARY_CTE_SQL).toContain(
        'WITH captured_cte AS',
      );
      expect(DashboardSummaryRepository.SUMMARY_CTE_SQL).toContain(
        'refunded_cte AS',
      );
      expect(DashboardSummaryRepository.SUMMARY_CTE_SQL).toContain(
        'order_items_disc_cte AS',
      );
      expect(DashboardSummaryRepository.SUMMARY_CTE_SQL).toContain(
        'captured_summary AS',
      );
    });

    it('debe certificar que InventoryStatusRepository utiliza CTEs parametrizadas anti-duplicados', () => {
      expect(InventoryStatusRepository.INVENTORY_TRAFFIC_LIGHT_SQL).toContain(
        'WITH preaggregated_variants_cte AS',
      );
      expect(InventoryStatusRepository.INVENTORY_TRAFFIC_LIGHT_SQL).toContain(
        'active_reservations_cte AS',
      );
      expect(InventoryStatusRepository.INVENTORY_TRAFFIC_LIGHT_SQL).toContain(
        'variant_availability_cte AS',
      );
    });

    it('debe certificar que TopProductsRepository utiliza CTEs netas y deterministas', () => {
      expect(TopProductsRepository.TOP_PRODUCTS_CTE_SQL).toContain(
        'WITH captured_orders_cte AS',
      );
      expect(TopProductsRepository.TOP_PRODUCTS_CTE_SQL).toContain(
        'refunded_orders_cte AS',
      );
      expect(TopProductsRepository.TOP_PRODUCTS_CTE_SQL).toContain(
        'captured_items_cte AS',
      );
    });

    it('debe certificar que CustomerRetentionRepository utiliza CTEs de lealtad sin JOINs cartesianos', () => {
      expect(CustomerRetentionRepository.RETENTION_AGGREGATION_SQL).toContain(
        'WITH period_captures AS',
      );
      expect(CustomerRetentionRepository.RETENTION_AGGREGATION_SQL).toContain(
        'period_refunds AS',
      );
      expect(CustomerRetentionRepository.RETENTION_AGGREGATION_SQL).toContain(
        'cohort_loyalty_summary AS',
      );
    });

    it('debe certificar que SalesChannelsRepository utiliza CTEs con preagregación independiente', () => {
      expect(SalesChannelsRepository.SALES_CHANNELS_CTE_SQL).toContain(
        'WITH captured_payments_cte AS',
      );
      expect(SalesChannelsRepository.SALES_CHANNELS_CTE_SQL).toContain(
        'refunded_payments_cte AS',
      );
      expect(SalesChannelsRepository.SALES_CHANNELS_CTE_SQL).toContain(
        'order_items_partition_cte AS',
      );
    });

    it('debe ejecutar exactamente una consulta por repositorio (O(1) llamadas, Cero consultas N+1)', async () => {
      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
        limit: 5,
        inventoryPage: 1,
        inventoryPageSize: 20,
      };

      await overviewService.getOverview(query);

      // Verificación de invocación única (cero bucles N+1 sobre entidades o transacciones)
      expect(mockSummaryRepo.getFinancialSummary).toHaveBeenCalledTimes(2); // 1 actual + 1 comparativo
      expect(mockSalesOverTimeRepo.getSalesOverTime).toHaveBeenCalledTimes(1);
      expect(mockInventoryRepo.getInventoryStatus).toHaveBeenCalledTimes(1);
      expect(
        mockInventoryRepo.getPaginatedInventoryItems,
      ).toHaveBeenCalledTimes(1);
      expect(mockTopProductsRepo.getTopProducts).toHaveBeenCalledTimes(1);
      expect(mockRetentionRepo.getCustomerRetention).toHaveBeenCalledTimes(1);
      expect(
        mockChannelsRepo.getSalesChannelsConsolidated,
      ).toHaveBeenCalledTimes(1);
    });
  });

  describe('2. Consistencia de Parámetros y Blindaje Anti-DoS en el Árbol de Llamadas', () => {
    it('debe propagar coherentemente branchId, limit y paginación a todos los submódulos', async () => {
      const branchId = '11111111-2222-3333-4444-555555555555';
      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
        branchId,
        limit: 15,
        inventoryPage: 3,
        inventoryPageSize: 25,
      };

      await overviewService.getOverview(query);

      expect(mockSummaryRepo.getFinancialSummary).toHaveBeenCalledWith(
        expect.objectContaining({ branchId }),
      );
      expect(mockSalesOverTimeRepo.getSalesOverTime).toHaveBeenCalledWith(
        expect.objectContaining({ branchId }),
      );
      expect(mockInventoryRepo.getInventoryStatus).toHaveBeenCalledWith(
        expect.objectContaining({ branchId }),
      );
      expect(mockInventoryRepo.getPaginatedInventoryItems).toHaveBeenCalledWith(
        expect.objectContaining({ page: 3, pageSize: 25, branchId }),
      );
      expect(mockTopProductsRepo.getTopProducts).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 15, branchId }),
      );
      expect(mockRetentionRepo.getCustomerRetention).toHaveBeenCalledWith(
        expect.objectContaining({ branchId }),
      );
      expect(
        mockChannelsRepo.getSalesChannelsConsolidated,
      ).toHaveBeenCalledWith(expect.objectContaining({ branchId }));
    });

    it('debe acotar limit a máximo 50 y pageSize a máximo 100 previniendo ataques de denegación de servicio (Anti-DoS)', async () => {
      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
        limit: 500, // Excesivo
        inventoryPageSize: 999, // Excesivo
      };

      await overviewService.getOverview(query);

      expect(mockTopProductsRepo.getTopProducts).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 50 }),
      );
      expect(mockInventoryRepo.getPaginatedInventoryItems).toHaveBeenCalledWith(
        expect.objectContaining({ pageSize: 100 }),
      );
    });
  });

  describe('3. Verificación de Coherencia Cruzada (Cross-Endpoint Consistency)', () => {
    it('debe certificar paridad matemática milimétrica entre summary, salesOverTime y salesChannels', async () => {
      const query: GetDashboardQueryDto = { period: DashboardPeriodEnum.MONTH };
      const overview = await overviewService.getOverview(query);

      const summaryRevenue = overview.summary.totalRevenue.currentValue;
      expect(summaryRevenue).toBe(10000.0);

      // Suma de buckets en salesOverTime
      const sumSeriesRevenue = overview.salesOverTime.reduce(
        (acc, pt) => acc + pt.revenue,
        0,
      );
      expect(sumSeriesRevenue).toBe(summaryRevenue);

      // Suma de canales de venta
      const sumChannelsRevenue =
        overview.salesChannels.online.revenue +
        overview.salesChannels.pos.revenue +
        overview.salesChannels.unknown.revenue;
      expect(sumChannelsRevenue).toBe(summaryRevenue);

      // Fidelización: totalActiveCustomers = oneTimeBuyers + recurrentBuyers
      expect(overview.customerRetention.totalActiveCustomers).toBe(
        overview.customerRetention.oneTimeBuyers +
          overview.customerRetention.recurrentBuyers,
      );

      // Inventario: totalItemsCount = green + yellow + red
      expect(overview.inventory.pagination?.total).toBe(
        overview.inventory.greenStockCount +
          overview.inventory.yellowStockCount +
          overview.inventory.redStockCount,
      );

      // Coherencia de calidad de datos
      expect(overview.dataQuality.dataCompletenessScore).toBe(100);
      expect(overview.dataQuality.warnings).toEqual([]);
    });

    it('debe certificar que los endpoints individuales devuelven exactamente los mismos valores que overview', async () => {
      const query: GetDashboardQueryDto = { period: DashboardPeriodEnum.MONTH };

      const [overview, summaryRes, salesTimeRes] = await Promise.all([
        controller.getOverview(query, mockUser),
        controller.getSummary(query, mockUser),
        controller.getSalesOverTime(query, mockUser),
      ]);

      // Paridad milimétrica en Summary
      expect(summaryRes.summary.totalRevenue.currentValue).toBe(
        overview.summary.totalRevenue.currentValue,
      );
      expect(summaryRes.summary.totalSalesCount.currentValue).toBe(
        overview.summary.totalSalesCount.currentValue,
      );
      expect(summaryRes.ticketAverage.currentValue).toBe(
        overview.ticketAverage.currentValue,
      );

      // Paridad milimétrica en SalesOverTime
      expect(salesTimeRes).toEqual(overview.salesOverTime);
    });

    it('debe detectar y advertir en dataQuality si existe discrepancia contable entre la serie temporal y el resumen', async () => {
      // Mock con discrepancia contable (serie reporta 8,000 pero summary reporta 10,000)
      mockSalesOverTimeRepo.getSalesOverTime = jest.fn().mockResolvedValue({
        granularity: DashboardGranularity.WEEK,
        timezone: 'America/El_Salvador',
        totalRevenue: 8000.0,
        totalSalesCount: 80,
        points: [
          {
            index: 0,
            bucket: 'Semana 1',
            label: '01 Oct - 07 Oct',
            startUtc: '2026-10-01T06:00:00.000Z',
            endUtcExclusive: '2026-10-08T06:00:00.000Z',
            revenue: 8000.0,
            salesCount: 80,
            averageTicket: 100.0,
            isPartial: false,
            daysCount: 7,
          },
        ],
      });

      const overview = await overviewService.getOverview({
        period: DashboardPeriodEnum.MONTH,
      });

      expect(overview.dataQuality.warnings.length).toBeGreaterThan(0);
      expect(overview.dataQuality.warnings[0]).toContain(
        'Discrepancia contable en validación cruzada',
      );
      expect(overview.dataQuality.dataCompletenessScore).toBeLessThan(100);
    });
  });

  describe('4. Estabilidad Estructural ante Períodos Vacíos', () => {
    it('debe retornar ceros estructurales (0, 0.00, []) sin datos simulados cuando no hay actividad', async () => {
      mockSummaryRepo.getFinancialSummary = jest.fn().mockResolvedValue({
        salesCount: 0,
        collectedGross: '0.00',
        refunds: '0.00',
        discounts: '0.00',
        deliveryCosts: '0.00',
        tax: '0.00',
        netRevenue: '0.00',
        refundsCount: 0,
        baseCurrency: 'USD',
        taxRegime: 'TAX_INCLUDED' as any,
        taxRate: '0.1300',
        isReconciled: true,
        isPeriodEmpty: true,
      });

      mockSalesOverTimeRepo.getSalesOverTime = jest.fn().mockResolvedValue({
        granularity: DashboardGranularity.WEEK,
        timezone: 'America/El_Salvador',
        totalRevenue: 0,
        totalSalesCount: 0,
        points: [],
      });

      mockTopProductsRepo.getTopProducts = jest.fn().mockResolvedValue([]);
      mockTopProductsRepo.toTopProductItemDtos = jest.fn().mockReturnValue([]);

      mockRetentionRepo.getCustomerRetention = jest.fn().mockResolvedValue({
        uniquePurchaseCustomers: 0,
        repeatCustomers: 0,
        totalIdentifiedCustomers: 0,
        uniquePurchaseRate: null,
        repeatCustomerRate: null,
        uniquePurchaseRateFormatted: '0.00%',
        repeatCustomerRateFormatted: '0.00%',
        anonymousSales: {
          orderCount: 0,
          totalRevenue: '0.00',
          percentageOfTotalOrders: null,
          percentageOfTotalRevenue: null,
          percentageOfTotalOrdersFormatted: '0.00%',
          percentageOfTotalRevenueFormatted: '0.00%',
        },
        periodTotals: { totalOrdersCount: 0, totalRevenue: '0.00' },
        isPeriodEmpty: true,
      });

      mockChannelsRepo.getSalesChannelsConsolidated = jest
        .fn()
        .mockResolvedValue({
          online: {
            channel: 'ONLINE',
            salesCount: 0,
            grossRevenue: '0.00',
            refunds: '0.00',
            netRevenue: '0.00',
            refundsCount: 0,
            productRevenue: '0.00',
            serviceRevenue: '0.00',
            physicalUnitsCount: 0,
            serviceUnitsCount: 0,
            percentageOfTotal: 0,
          },
          pos: {
            channel: 'PHYSICAL',
            salesCount: 0,
            grossRevenue: '0.00',
            refunds: '0.00',
            netRevenue: '0.00',
            refundsCount: 0,
            productRevenue: '0.00',
            serviceRevenue: '0.00',
            physicalUnitsCount: 0,
            serviceUnitsCount: 0,
            percentageOfTotal: 0,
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
            percentageOfTotal: 0,
          },
          totalNetRevenue: '0.00',
          totalGrossRevenue: '0.00',
          totalRefunds: '0.00',
          totalTransactionsCount: 0,
          baseCurrency: 'USD',
          isPeriodEmpty: true,
          isReconciled: true,
        });

      mockChannelsRepo.toSalesChannelsDto = jest.fn().mockReturnValue({
        online: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
        pos: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
        unknown: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
      });

      const overview = await overviewService.getOverview({
        period: DashboardPeriodEnum.MONTH,
      });

      expect(overview.summary.totalRevenue.currentValue).toBe(0);
      expect(overview.summary.totalSalesCount.currentValue).toBe(0);
      expect(overview.salesOverTime).toEqual([]);
      expect(overview.topProducts).toEqual([]);
      expect(overview.customerRetention.totalActiveCustomers).toBe(0);
      expect(overview.salesChannels.online.revenue).toBe(0);
      expect(overview.dataQuality.zeroPiiCertified).toBe(true);
    });
  });
});
