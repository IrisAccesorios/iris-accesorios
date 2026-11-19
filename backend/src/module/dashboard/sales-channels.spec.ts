import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { SalesChannelsRepository } from './repositories/sales-channels.repository';
import { SalesChannelsService } from './services/sales-channels.service';
import { DashboardPeriodService } from './services/dashboard-period.service';
import { DashboardService } from './services/dashboard.service';
import { DashboardRepository } from './repositories/dashboard.repository';
import { PeriodService } from './services/period.service';
import { DashboardController, AuthenticatedUser } from './dashboard.controller';
import { GetDashboardQueryDto } from './dto/get-dashboard-query.dto';
import { SalesChannelsResponseDto } from './dto/sales-channels-response.dto';
import { SalesChannelType } from './interfaces/sales-fact.interface';

describe('Sales Channels Distribution & Governance Suite (GET /dashboard/sales-channels)', () => {
  let controller: DashboardController;
  let service: SalesChannelsService;
  let queryMock: jest.Mock;

  const adminUser: AuthenticatedUser = {
    userId: 'admin-lead-uuid',
    email: 'qa.lead@enterprise.com',
    roles: ['ADMIN'],
    rol: 'ADMIN',
    permissions: ['dashboard:read'],
    branchId: null,
  };

  beforeEach(async () => {
    queryMock = jest.fn();

    const mockDataSource = {
      query: queryMock,
    };

    const mockDashboardRepo = {
      getRevenueMetrics: jest.fn().mockResolvedValue({
        revenue: 20000,
        salesCount: 150,
      }),
      getInventoryAlertMetrics: jest.fn().mockResolvedValue({
        greenStockCount: 50,
        yellowStockCount: 10,
        redStockCount: 5,
        totalValuation: 30000,
      }),
      getCustomerRetentionMetrics: jest.fn().mockResolvedValue({
        oneTimeBuyers: 60,
        recurrentBuyers: 40,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        PeriodService,
        DashboardPeriodService,
        SalesChannelsService,
        SalesChannelsRepository,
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
    service = module.get<SalesChannelsService>(SalesChannelsService);
  });

  describe('Escenario A: Período con ventas exclusivamente Online (ONLINE)', () => {
    it('debe registrar el 100% de los ingresos en ONLINE con share: 100% y coverageRatio: 100%', async () => {
      queryMock.mockResolvedValue([
        {
          channel: 'ONLINE',
          salesCount: 100,
          grossRevenue: '15000.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '15000.00',
          productRevenue: '14500.00',
          serviceRevenue: '500.00',
          physicalUnits: 250,
          serviceUnits: 15,
        },
        {
          channel: 'PHYSICAL',
          salesCount: 0,
          grossRevenue: '0.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '0.00',
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnits: 0,
          serviceUnits: 0,
        },
        {
          channel: 'UNKNOWN',
          salesCount: 0,
          grossRevenue: '0.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '0.00',
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnits: 0,
          serviceUnits: 0,
        },
      ]);

      const query: GetDashboardQueryDto = {
        startDate: '2026-10-01',
        endDate: '2026-10-15',
      };

      const response = (await controller.getSalesChannels(
        query,
        adminUser,
      )) as SalesChannelsResponseDto;

      expect(response).toBeDefined();
      expect(response.summary.totalRevenue).toBe('15000.00');
      expect(response.summary.totalSalesCount).toBe(100);

      expect(response.coverageRatio).toBe(100.0);
      expect(response.coverageRatioFormatted).toBe('100.00%');
      expect(response.identifiedSalesCount).toBe(100);
      expect(response.unidentifiedSalesCount).toBe(0);

      const onlineItem = response.channels.find(
        (c) => c.channel === SalesChannelType.ONLINE,
      );
      const posItem = response.channels.find(
        (c) => c.channel === SalesChannelType.PHYSICAL,
      );
      const unknownItem = response.channels.find(
        (c) => c.channel === SalesChannelType.UNKNOWN,
      );

      expect(onlineItem).toBeDefined();
      expect(onlineItem!.revenue).toBe('15000.00');
      expect(onlineItem!.share).toBe(100.0);
      expect(onlineItem!.shareFormatted).toBe('100.00%');

      expect(posItem).toBeDefined();
      expect(posItem!.revenue).toBe('0.00');
      expect(posItem!.salesCount).toBe(0);
      expect(posItem!.share).toBe(0);

      expect(unknownItem).toBeDefined();
      expect(unknownItem!.revenue).toBe('0.00');
      expect(unknownItem!.share).toBe(0);
    });
  });

  describe('Escenario B: Período con ventas físicas del POS (PHYSICAL)', () => {
    it('debe registrar las ventas del POS sumando los servicios y segregando las unidades de inventario', async () => {
      queryMock.mockResolvedValue([
        {
          channel: 'ONLINE',
          salesCount: 0,
          grossRevenue: '0.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '0.00',
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnits: 0,
          serviceUnits: 0,
        },
        {
          channel: 'PHYSICAL',
          salesCount: 40,
          grossRevenue: '8500.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '8500.00',
          productRevenue: '7500.00',
          serviceRevenue: '1000.00',
          physicalUnits: 120,
          serviceUnits: 20,
        },
        {
          channel: 'UNKNOWN',
          salesCount: 0,
          grossRevenue: '0.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '0.00',
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnits: 0,
          serviceUnits: 0,
        },
      ]);

      const query: GetDashboardQueryDto = {
        startDate: '2026-10-01',
        endDate: '2026-10-15',
      };

      const response = (await controller.getSalesChannels(
        query,
        adminUser,
      )) as SalesChannelsResponseDto;

      expect(response.summary.totalRevenue).toBe('8500.00');
      expect(response.coverageRatio).toBe(100.0);

      const posItem = response.channels.find(
        (c) => c.channel === SalesChannelType.PHYSICAL,
      );
      expect(posItem).toBeDefined();
      expect(posItem!.revenue).toBe('8500.00');
      expect(posItem!.share).toBe(100.0);
      expect(posItem!.productRevenue).toBe('7500.00');
      expect(posItem!.serviceRevenue).toBe('1000.00');
      expect(posItem!.physicalUnits).toBe(120);
      expect(posItem!.serviceUnits).toBe(20);
    });
  });

  describe('Escenario C: Ventas antiguas sin canal de origen (UNKNOWN)', () => {
    it('debe preservar transparentemente los registros como UNKNOWN sin redistribución arbitraria', async () => {
      queryMock.mockResolvedValue([
        {
          channel: 'ONLINE',
          salesCount: 0,
          grossRevenue: '0.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '0.00',
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnits: 0,
          serviceUnits: 0,
        },
        {
          channel: 'PHYSICAL',
          salesCount: 0,
          grossRevenue: '0.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '0.00',
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnits: 0,
          serviceUnits: 0,
        },
        {
          channel: 'UNKNOWN',
          salesCount: 25,
          grossRevenue: '3200.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '3200.00',
          productRevenue: '3200.00',
          serviceRevenue: '0.00',
          physicalUnits: 45,
          serviceUnits: 0,
        },
      ]);

      const query: GetDashboardQueryDto = {
        startDate: '2026-10-01',
        endDate: '2026-10-15',
      };

      const response = (await controller.getSalesChannels(
        query,
        adminUser,
      )) as SalesChannelsResponseDto;

      expect(response.summary.totalRevenue).toBe('3200.00');

      expect(response.coverageRatio).toBe(0.0);
      expect(response.coverageRatioFormatted).toBe('0.00%');
      expect(response.identifiedSalesCount).toBe(0);
      expect(response.unidentifiedSalesCount).toBe(25);
      expect(response.unidentifiedRevenue).toBe('3200.00');

      const unknownItem = response.channels.find(
        (c) => c.channel === SalesChannelType.UNKNOWN,
      );
      expect(unknownItem!.revenue).toBe('3200.00');
      expect(unknownItem!.share).toBe(100.0);
      expect(unknownItem!.shareFormatted).toBe('100.00%');
    });
  });

  describe('Escenario D: Reembolso o reverso aplicado a ventas físicas y online', () => {
    it('debe deducir las devoluciones con exactitud en el canal respectivo (netRevenue = grossRevenue - refunds)', async () => {
      queryMock.mockResolvedValue([
        {
          channel: 'ONLINE',
          salesCount: 80,
          grossRevenue: '10000.00',
          refundsCount: 3,
          refundAmount: '500.00',
          netRevenue: '9500.00',
          productRevenue: '9000.00',
          serviceRevenue: '500.00',
          physicalUnits: 150,
          serviceUnits: 10,
        },
        {
          channel: 'PHYSICAL',
          salesCount: 35,
          grossRevenue: '5000.00',
          refundsCount: 2,
          refundAmount: '300.00',
          netRevenue: '4700.00',
          productRevenue: '4200.00',
          serviceRevenue: '500.00',
          physicalUnits: 70,
          serviceUnits: 5,
        },
        {
          channel: 'UNKNOWN',
          salesCount: 0,
          grossRevenue: '0.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '0.00',
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnits: 0,
          serviceUnits: 0,
        },
      ]);

      const query: GetDashboardQueryDto = {
        startDate: '2026-10-01',
        endDate: '2026-10-31',
      };

      const response = (await controller.getSalesChannels(
        query,
        adminUser,
      )) as SalesChannelsResponseDto;

      expect(response.summary.totalGrossRevenue).toBe('15000.00');
      expect(response.summary.totalRefunds).toBe('800.00');
      expect(response.summary.totalRevenue).toBe('14200.00');
      expect(response.summary.totalRefundsCount).toBe(5);
      expect(response.isReconciled).toBe(true);

      const onlineItem = response.channels.find(
        (c) => c.channel === SalesChannelType.ONLINE,
      );
      expect(onlineItem!.grossRevenue).toBe('10000.00');
      expect(onlineItem!.refunds).toBe('500.00');
      expect(onlineItem!.revenue).toBe('9500.00');
      expect(onlineItem!.share).toBe(66.9);
      expect(onlineItem!.shareFormatted).toBe('66.90%');

      const posItem = response.channels.find(
        (c) => c.channel === SalesChannelType.PHYSICAL,
      );
      expect(posItem!.grossRevenue).toBe('5000.00');
      expect(posItem!.refunds).toBe('300.00');
      expect(posItem!.revenue).toBe('4700.00');
      expect(posItem!.share).toBe(33.1);
      expect(posItem!.shareFormatted).toBe('33.10%');
    });
  });

  describe('Escenario E: Validación de no división por cero cuando no existen ventas', () => {
    it('debe responder con isPeriodEmpty: true, share: 0 y coverageRatio: null sin arrojar excepciones', async () => {
      queryMock.mockResolvedValue([]);

      const query: GetDashboardQueryDto = {
        startDate: '2026-01-01',
        endDate: '2026-01-02',
      };

      const response = (await controller.getSalesChannels(
        query,
        adminUser,
      )) as SalesChannelsResponseDto;

      expect(response.isPeriodEmpty).toBe(true);
      expect(response.summary.totalRevenue).toBe('0.00');
      expect(response.summary.totalSalesCount).toBe(0);
      expect(response.coverageRatio).toBeNull();
      expect(response.coverageRatioFormatted).toBe('0.00%');

      for (const ch of response.channels) {
        expect(ch.revenue).toBe('0.00');
        expect(ch.salesCount).toBe(0);
        expect(ch.share).toBe(0);
        expect(ch.shareFormatted).toBe('0.00%');
      }
    });
  });
});
