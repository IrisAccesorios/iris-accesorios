import { DashboardService } from './dashboard.service';
import { PeriodService } from './period.service';
import { DashboardRepository } from '../repositories/dashboard.repository';
import { GetDashboardQueryDto } from '../dto/get-dashboard-query.dto';
import { DashboardPeriodEnum } from '../enums/dashboard.enums';

describe('DashboardService - Integración de Ticket Promedio en Overview y Summary', () => {
  let service: DashboardService;
  let mockPeriodService: Partial<PeriodService>;
  let mockRepository: Partial<DashboardRepository>;

  beforeEach(() => {
    mockPeriodService = {
      resolveMainPeriod: jest.fn().mockReturnValue({
        startDate: new Date('2026-10-01T06:00:00.000Z'),
        endDate: new Date('2026-11-01T06:00:00.000Z'),
        granularity: 'MONTH' as any,
        timezone: 'America/El_Salvador',
      }),
      resolveComparisonPeriod: jest.fn().mockReturnValue({
        type: 'LIKE_FOR_LIKE' as any,
        startDate: new Date('2026-09-01T06:00:00.000Z'),
        endDate: new Date('2026-10-01T06:00:00.000Z'),
        isAvailable: true,
      }),
    };

    mockRepository = {
      getRevenueMetrics: jest.fn(),
      getInventoryAlertMetrics: jest.fn().mockResolvedValue({
        greenStockCount: 50,
        yellowStockCount: 20,
        redStockCount: 5,
        totalValuation: 125000.0,
      }),
      getCustomerRetentionMetrics: jest.fn().mockResolvedValue({
        oneTimeBuyers: 80,
        recurrentBuyers: 20,
      }),
    };

    service = new DashboardService(
      mockPeriodService as PeriodService,
      mockRepository as DashboardRepository,
    );
  });

  it('debe calcular ticketAverage como totalRevenue / salesCount y serializarlo como string en overview y summary', async () => {
    // Período actual: $15,000 / 300 ventas = $50.00
    // Período anterior: $12,000 / 300 ventas = $40.00
    (mockRepository.getRevenueMetrics as jest.Mock)
      .mockResolvedValueOnce({ revenue: 15000.0, salesCount: 300 })
      .mockResolvedValueOnce({ revenue: 12000.0, salesCount: 300 });

    const query: GetDashboardQueryDto = {
      period: DashboardPeriodEnum.MONTH,
    };

    const overview = await service.getOverview(query);

    // Verificación en la raíz de Overview
    expect(overview.ticketAverage).toBeDefined();
    expect(overview.ticketAverage.currentValue).toBe('50.00');
    expect(overview.ticketAverage.previousValue).toBe('40.00');
    expect(overview.ticketAverage.absoluteChange).toBe(10);
    expect(overview.ticketAverage.changePercentage).toBe(25);
    expect(overview.ticketAverage.trend).toBe('UP');
    expect(overview.ticketAverage.formattedChange).toBe('+25.00%');
    expect(overview.ticketAverage.isAvailable).toBe(true);

    // Verificación en SummarySectionDto
    expect(overview.summary.ticketAverage).toBeDefined();
    expect(overview.summary.ticketAverage?.currentValue).toBe('50.00');
    expect(overview.summary.ticketAverage?.previousValue).toBe('40.00');
  });

  it('debe proteger contra división por cero cuando salesCount === 0 con reason: "NO_COMPLETED_SALES"', async () => {
    // Período actual sin ventas concretadas
    (mockRepository.getRevenueMetrics as jest.Mock)
      .mockResolvedValueOnce({ revenue: 0.0, salesCount: 0 })
      .mockResolvedValueOnce({ revenue: 5000.0, salesCount: 100 });

    const query: GetDashboardQueryDto = {
      period: DashboardPeriodEnum.MONTH,
    };

    const overview = await service.getOverview(query);

    expect(overview.ticketAverage.currentValue).toBeNull();
    expect(overview.ticketAverage.reason).toBe('NO_COMPLETED_SALES');
    expect(overview.ticketAverage.isAvailable).toBe(false);
    expect(overview.ticketAverage.previousValue).toBe('50.00');
    expect(overview.ticketAverage.trend).toBe('DOWN');

    // Comprobación en Summary
    expect(overview.summary.ticketAverage?.currentValue).toBeNull();
    expect(overview.summary.ticketAverage?.reason).toBe('NO_COMPLETED_SALES');
  });
});
