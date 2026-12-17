import { DashboardOverviewService } from './dashboard-overview.service';
import { DashboardPeriodEnum, ComparisonType } from '../enums/dashboard.enums';

/** Regresiones del reporte: tax calculado, 0 real y dato no disponible. */
describe('DashboardOverviewService - contrato de IVA y fallback', () => {
  const currentWindow = {
    period: DashboardPeriodEnum.MONTH,
    timezone: 'America/El_Salvador',
    localStartDate: '2026-10-01',
    localEndDate: '2026-10-31',
    startUtc: new Date('2026-10-01T06:00:00.000Z'),
    endUtcExclusive: new Date('2026-11-01T06:00:00.000Z'),
    asOf: new Date('2026-10-15T22:30:00.000Z'),
  };
  const comparisonWindow = {
    isAvailable: true,
    type: ComparisonType.LIKE_FOR_LIKE,
    localStartDate: '2026-09-01',
    localEndDate: '2026-09-30',
    startUtc: new Date('2026-09-01T06:00:00.000Z'),
    endUtcExclusive: new Date('2026-10-01T06:00:00.000Z'),
  };
  const completeSummary = {
    salesCount: 2,
    collectedGross: '113.00',
    refunds: '0.00',
    discounts: '0.00',
    deliveryCosts: '0.00',
    tax: '13.00',
    netRevenue: '100.00',
    isPeriodEmpty: false,
  };

  function createSubject() {
    const financial = { getFinancialSummary: jest.fn() };
    const fallback = { getRevenueMetrics: jest.fn() };
    const period = {
      calculatePeriodWindow: jest.fn().mockReturnValue(currentWindow),
    };
    const comparison = {
      createUnifiedTemporalContext: jest
        .fn()
        .mockReturnValue({ comparisonWindow }),
    };
    const timeline = {
      getSalesOverTime: jest.fn().mockResolvedValue({ points: [] }),
    };
    const inventory = {
      getInventoryStatus: jest.fn().mockResolvedValue({
        greenStockCount: 0,
        yellowStockCount: 0,
        redStockCount: 0,
        totalValuation: 0,
        totalItemsCount: 0,
      }),
      getPaginatedInventoryItems: jest.fn().mockResolvedValue([]),
    };
    const topProducts = {
      getTopProducts: jest.fn().mockResolvedValue([]),
      toTopProductItemDtos: jest.fn().mockReturnValue([]),
    };
    const retention = {
      getCustomerRetention: jest.fn().mockResolvedValue({
        uniquePurchaseCustomers: 0,
        repeatCustomers: 0,
        repeatCustomerRate: null,
        totalIdentifiedCustomers: 0,
      }),
    };
    const channels = {
      getSalesChannelsConsolidated: jest.fn().mockResolvedValue({}),
      toSalesChannelsDto: jest.fn().mockReturnValue({
        online: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
        pos: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
        unknown: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
      }),
    };
    const service = new DashboardOverviewService(
      period as never,
      comparison as never,
      financial as never,
      timeline as never,
      inventory as never,
      topProducts as never,
      retention as never,
      channels as never,
      fallback as never,
    );
    return { service, financial, fallback };
  }

  it('retorna el IVA real cuando funciona el repositorio principal', async () => {
    const { service, financial, fallback } = createSubject();
    financial.getFinancialSummary.mockResolvedValue(completeSummary);

    const result = await service.getOverview({});

    expect(result.summary.breakdown?.taxes).toBe(13);
    expect(fallback.getRevenueMetrics).not.toHaveBeenCalled();
  });

  it('mantiene 0 cuando el impuesto fue calculado como 0.00', async () => {
    const { service, financial } = createSubject();
    financial.getFinancialSummary.mockResolvedValue({
      ...completeSummary,
      tax: '0.00',
    });

    const result = await service.getOverview({});

    expect(result.summary.breakdown?.taxes).toBe(0);
  });

  it('devuelve null, no 0, cuando el fallback actual no conoce el IVA', async () => {
    const { service, financial, fallback } = createSubject();
    financial.getFinancialSummary
      .mockRejectedValueOnce(new Error('Consulta principal caída'))
      .mockResolvedValueOnce(completeSummary);
    fallback.getRevenueMetrics.mockResolvedValue({
      revenue: 113,
      salesCount: 2,
    });

    const result = await service.getOverview({});

    expect(result.summary.breakdown?.taxes).toBeNull();
    expect(fallback.getRevenueMetrics).toHaveBeenCalledTimes(1);
  });

  it('aplica el mismo contrato al fallback del período anterior', async () => {
    const { service, financial, fallback } = createSubject();
    financial.getFinancialSummary
      .mockRejectedValueOnce(new Error('Consulta actual caída'))
      .mockRejectedValueOnce(new Error('Consulta anterior caída'));
    fallback.getRevenueMetrics
      .mockResolvedValueOnce({ revenue: 113, salesCount: 2 })
      .mockResolvedValueOnce({ revenue: 75, salesCount: 1 });

    const result = await service.getOverview({});

    expect(result.summary.breakdown?.taxes).toBeNull();
    expect(result.summary.totalRevenue.previousValue).toBe(75);
    expect(fallback.getRevenueMetrics).toHaveBeenCalledWith(
      comparisonWindow.startUtc,
      comparisonWindow.endUtcExclusive,
      undefined,
    );
    expect(fallback.getRevenueMetrics).toHaveBeenCalledTimes(2);
  });
});
