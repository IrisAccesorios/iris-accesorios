import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { DashboardOverviewService } from './dashboard-overview.service';
import {
  DashboardPeriodService,
  DashboardPeriodWindow,
} from './dashboard-period.service';
import { ComparisonPeriodService } from './comparison-period.service';
import { DashboardSummaryRepository } from '../repositories/dashboard-summary.repository';
import { SalesOverTimeRepository } from '../repositories/sales-over-time.repository';
import { InventoryStatusRepository } from '../repositories/inventory-status.repository';
import { TopProductsRepository } from '../repositories/top-products.repository';
import { CustomerRetentionRepository } from '../repositories/customer-retention.repository';
import { SalesChannelsRepository } from '../repositories/sales-channels.repository';
import { GetDashboardQueryDto } from '../dto/get-dashboard-query.dto';
import { DashboardPeriodEnum, ComparisonType } from '../enums/dashboard.enums';

describe('DashboardOverviewService - Orquestador Principal & Transacciones de Solo Lectura', () => {
  let service: DashboardOverviewService;
  let periodService: DashboardPeriodService;
  let comparisonPeriodService: ComparisonPeriodService;

  const mockPeriodWindow: DashboardPeriodWindow = {
    period: DashboardPeriodEnum.MONTH,
    timezone: 'America/El_Salvador',
    localStartDate: '2026-10-01',
    localEndDate: '2026-10-31',
    startUtc: new Date('2026-10-01T06:00:00.000Z'),
    endUtcExclusive: new Date('2026-11-01T06:00:00.000Z'),
    asOf: new Date('2026-10-15T22:30:00.000Z'),
  };

  const mockComparisonWindow = {
    type: ComparisonType.LIKE_FOR_LIKE,
    isAvailable: true,
    period: DashboardPeriodEnum.MONTH,
    timezone: 'America/El_Salvador',
    localStartDate: '2026-09-01',
    localEndDate: '2026-09-30',
    startUtc: new Date('2026-09-01T06:00:00.000Z'),
    endUtcExclusive: new Date('2026-10-01T06:00:00.000Z'),
    durationDays: 30,
    asOf: mockPeriodWindow.asOf,
  };

  const mockSummaryRepo = {
    getFinancialSummary: jest.fn(),
  };

  const mockSalesOverTimeRepo = {
    getSalesOverTime: jest.fn(),
  };

  const mockInventoryStatusRepo = {
    getInventoryStatus: jest.fn(),
    getPaginatedInventoryItems: jest.fn().mockResolvedValue([]),
    toInventorySectionDto: jest.fn(),
  };

  const mockTopProductsRepo = {
    getTopProducts: jest.fn(),
    toTopProductItemDtos: jest.fn(),
  };

  const mockCustomerRetentionRepo = {
    getCustomerRetention: jest.fn(),
  };

  const mockSalesChannelsRepo = {
    getSalesChannelsConsolidated: jest.fn(),
    toSalesChannelsDto: jest.fn(),
  };

  const mockQueryRunner = {
    connect: jest.fn().mockResolvedValue(undefined),
    startTransaction: jest.fn().mockResolvedValue(undefined),
    query: jest.fn().mockResolvedValue(undefined),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    rollbackTransaction: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
  };

  const mockDataSource = {
    isInitialized: true,
    createQueryRunner: jest.fn().mockReturnValue(mockQueryRunner),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DashboardOverviewService,
        {
          provide: DashboardPeriodService,
          useValue: {
            calculatePeriodWindow: jest.fn().mockReturnValue(mockPeriodWindow),
          },
        },
        {
          provide: ComparisonPeriodService,
          useValue: {
            createUnifiedTemporalContext: jest.fn().mockReturnValue({
              currentWindow: mockPeriodWindow,
              comparisonWindow: mockComparisonWindow,
            }),
          },
        },
        { provide: DashboardSummaryRepository, useValue: mockSummaryRepo },
        { provide: SalesOverTimeRepository, useValue: mockSalesOverTimeRepo },
        {
          provide: InventoryStatusRepository,
          useValue: mockInventoryStatusRepo,
        },
        { provide: TopProductsRepository, useValue: mockTopProductsRepo },
        {
          provide: CustomerRetentionRepository,
          useValue: mockCustomerRetentionRepo,
        },
        { provide: SalesChannelsRepository, useValue: mockSalesChannelsRepo },
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    service = module.get<DashboardOverviewService>(DashboardOverviewService);
    periodService = module.get<DashboardPeriodService>(DashboardPeriodService);
    comparisonPeriodService = module.get<ComparisonPeriodService>(
      ComparisonPeriodService,
    );
  });

  describe('1. Resolución Única de Ventana Temporal (Single Resolution)', () => {
    it('debe invocar DashboardPeriodService y ComparisonPeriodService exactamente UNA VEZ por petición', async () => {
      mockSummaryRepo.getFinancialSummary.mockResolvedValue({
        salesCount: 10,
        collectedGross: '1000.00',
        netRevenue: '1000.00',
      });
      mockSalesOverTimeRepo.getSalesOverTime.mockResolvedValue({ points: [] });
      mockInventoryStatusRepo.getInventoryStatus.mockResolvedValue({
        redStockCount: 1,
        yellowStockCount: 2,
        greenStockCount: 3,
        totalValuationCost: 500,
        totalItemsCount: 6,
      });
      mockInventoryStatusRepo.toInventorySectionDto.mockReturnValue({
        redStockCount: 1,
        yellowStockCount: 2,
        greenStockCount: 3,
        totalValuation: 500,
        thresholds: { greenMin: 31, yellowMin: 11, yellowMax: 30, redMax: 10 },
      });
      mockTopProductsRepo.getTopProducts.mockResolvedValue([]);
      mockTopProductsRepo.toTopProductItemDtos.mockReturnValue([]);
      mockCustomerRetentionRepo.getCustomerRetention.mockResolvedValue({
        uniquePurchaseCustomers: 5,
        repeatCustomers: 2,
        repeatCustomerRate: 28.57,
        totalIdentifiedCustomers: 7,
      });
      mockSalesChannelsRepo.getSalesChannelsConsolidated.mockResolvedValue({});
      mockSalesChannelsRepo.toSalesChannelsDto.mockReturnValue({
        online: { revenue: 1000, salesCount: 10, percentageOfTotal: 100 },
        pos: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
        unknown: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
      });

      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
        comparisonPeriod: ComparisonType.LIKE_FOR_LIKE,
        branchId: 'branch-uuid-test',
      };

      const result = await service.getOverview(query);

      // Verificación de resolución exactamente una vez
      expect(periodService.calculatePeriodWindow).toHaveBeenCalledTimes(1);
      expect(periodService.calculatePeriodWindow).toHaveBeenCalledWith(query);

      expect(
        comparisonPeriodService.createUnifiedTemporalContext,
      ).toHaveBeenCalledTimes(1);
      expect(
        comparisonPeriodService.createUnifiedTemporalContext,
      ).toHaveBeenCalledWith(mockPeriodWindow, ComparisonType.LIKE_FOR_LIKE);

      // El asOf del resultado coincide exactamente con el timestamp unificado
      expect(result.asOf).toBe(mockPeriodWindow.asOf.toISOString());

      // Todos los submódulos recibieron exactamente los mismos límites de tiempo
      expect(mockSummaryRepo.getFinancialSummary).toHaveBeenCalledWith(
        expect.objectContaining({
          startUtc: mockPeriodWindow.startUtc,
          endUtcExclusive: mockPeriodWindow.endUtcExclusive,
          branchId: 'branch-uuid-test',
        }),
      );
    });
  });

  describe('2. Aislamiento y Transacción de Solo Lectura (REPEATABLE READ & READ ONLY)', () => {
    it('debe iniciar una transacción REPEATABLE READ, configurar READ ONLY y hacer commit al finalizar', async () => {
      mockSummaryRepo.getFinancialSummary.mockResolvedValue({
        salesCount: 0,
        collectedGross: '0.00',
        netRevenue: '0.00',
      });
      mockSalesOverTimeRepo.getSalesOverTime.mockResolvedValue({ points: [] });
      mockInventoryStatusRepo.getInventoryStatus.mockResolvedValue({});
      mockInventoryStatusRepo.toInventorySectionDto.mockReturnValue({
        greenStockCount: 0,
        yellowStockCount: 0,
        redStockCount: 0,
        totalValuation: 0,
        thresholds: { greenMin: 31, yellowMin: 11, yellowMax: 30, redMax: 10 },
      });
      mockTopProductsRepo.getTopProducts.mockResolvedValue([]);
      mockTopProductsRepo.toTopProductItemDtos.mockReturnValue([]);
      mockCustomerRetentionRepo.getCustomerRetention.mockResolvedValue({
        uniquePurchaseCustomers: 0,
        repeatCustomers: 0,
        repeatCustomerRate: null,
        totalIdentifiedCustomers: 0,
      });
      mockSalesChannelsRepo.getSalesChannelsConsolidated.mockResolvedValue({});
      mockSalesChannelsRepo.toSalesChannelsDto.mockReturnValue({
        online: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
        pos: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
        unknown: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
      });

      await service.getOverview({});

      expect(mockDataSource.createQueryRunner).toHaveBeenCalledTimes(1);
      expect(mockQueryRunner.connect).toHaveBeenCalledTimes(1);
      expect(mockQueryRunner.startTransaction).toHaveBeenCalledWith(
        'REPEATABLE READ',
      );
      expect(mockQueryRunner.query).toHaveBeenCalledWith(
        'SET TRANSACTION READ ONLY',
      );
      expect(mockQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(mockQueryRunner.rollbackTransaction).not.toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalledTimes(1);
    });

    it('debe ejecutar rollback y liberar el QueryRunner si ocurre un fallo fatal en la transacción', async () => {
      mockSummaryRepo.getFinancialSummary.mockRejectedValue(
        new Error('Fallo crítico en base de datos'),
      );

      await expect(service.getOverview({})).rejects.toThrow(
        'Fallo crítico en base de datos',
      );

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(mockQueryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('3. Coordinación de Submódulos Analíticos en el Payload Consolidado', () => {
    it('debe ensamblar correctamente period, comparison, summary, ticketAverage, inventory, topProducts, retention y salesChannels', async () => {
      mockSummaryRepo.getFinancialSummary
        .mockResolvedValueOnce({
          salesCount: 20,
          collectedGross: '2500.00',
          netRevenue: '2500.00',
        })
        .mockResolvedValueOnce({
          salesCount: 15,
          collectedGross: '1800.00',
          netRevenue: '1800.00',
        });

      mockSalesOverTimeRepo.getSalesOverTime.mockResolvedValue({
        points: [
          {
            bucket: 'Semana 1',
            startUtc: '2026-10-01T06:00:00.000Z',
            endUtcExclusive: '2026-10-08T06:00:00.000Z',
            revenue: 2500,
            salesCount: 20,
            averageTicket: 125,
          },
        ],
      });

      mockInventoryStatusRepo.getInventoryStatus.mockResolvedValue({
        redStockCount: 4,
        yellowStockCount: 8,
        greenStockCount: 20,
        totalValuationCost: 45000,
        totalItemsCount: 32,
        snapshotAsOf: '2026-10-15T22:30:00.000Z',
      });
      mockInventoryStatusRepo.getPaginatedInventoryItems.mockResolvedValue([]);

      mockTopProductsRepo.getTopProducts.mockResolvedValue([]);
      mockTopProductsRepo.toTopProductItemDtos.mockReturnValue([
        {
          productId: 'prod-1',
          productName: 'Producto Estrella',
          sku: 'SKU-001',
          unitsSold: 50,
          revenueGenerated: 2500,
        },
      ]);

      mockCustomerRetentionRepo.getCustomerRetention.mockResolvedValue({
        uniquePurchaseCustomers: 12,
        repeatCustomers: 8,
        repeatCustomerRate: 40.0,
        totalIdentifiedCustomers: 20,
      });

      mockSalesChannelsRepo.getSalesChannelsConsolidated.mockResolvedValue({});
      mockSalesChannelsRepo.toSalesChannelsDto.mockReturnValue({
        online: { revenue: 2000, salesCount: 15, percentageOfTotal: 80 },
        pos: { revenue: 500, salesCount: 5, percentageOfTotal: 20 },
        unknown: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
      });

      const response = await service.getOverview({
        period: DashboardPeriodEnum.MONTH,
        comparisonPeriod: ComparisonType.LIKE_FOR_LIKE,
      });

      expect(response.period.startDate).toBe(
        mockPeriodWindow.startUtc.toISOString(),
      );
      expect(response.period.endDate).toBe(
        mockPeriodWindow.endUtcExclusive.toISOString(),
      );
      expect(response.comparison.isAvailable).toBe(true);
      expect(response.summary.totalRevenue.currentValue).toBe(2500);
      expect(response.summary.totalRevenue.previousValue).toBe(1800);
      expect(response.ticketAverage.currentValue).toBe('125.00'); // 2500 / 20 = 125.00
      expect(response.inventory.greenStockCount).toBe(20);
      expect(response.topProducts).toHaveLength(1);
      expect(response.customerRetention.totalActiveCustomers).toBe(20);
      expect(response.salesChannels.online.percentageOfTotal).toBe(80);
      expect(response.dataQuality.registeredOrdersCount).toBe(20);
    });
  });
});
