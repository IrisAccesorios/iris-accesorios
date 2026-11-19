import {
  CustomerRetentionResponseDto,
  RetentionPeriodDto,
  BuyerSegmentMetricsDto,
  AnonymousSalesMetricsDto,
  CustomerRetentionMetadataDto,
} from './customer-retention-response.dto';

describe('CustomerRetentionResponseDto - Contrato de Salida y Serialización', () => {
  it('debe instanciarse correctamente con todos los campos requeridos y opcionales', () => {
    const period: RetentionPeriodDto = {
      startDate: '2026-10-01T00:00:00.000Z',
      endDate: '2026-10-31T23:59:59.999Z',
      timezone: 'America/El_Salvador',
      branchId: 'branch-uuid-1',
    };

    const oneTimeBuyers: BuyerSegmentMetricsDto = {
      count: 342,
      percentage: 64.53,
      percentageFormatted: '64.53%',
      description:
        'Clientes con exactamente 1 compra completada histórica acumulada.',
    };

    const repeatBuyers: BuyerSegmentMetricsDto = {
      count: 188,
      percentage: 35.47,
      percentageFormatted: '35.47%',
      description:
        'Clientes con 2 o más compras completadas históricas acumuladas.',
    };

    const unidentifiedSales: AnonymousSalesMetricsDto = {
      orderCount: 94,
      totalRevenue: 4825.5,
      percentageOfTotalOrders: 15.06,
      percentageOfTotalRevenue: 12.38,
      percentageOfTotalOrdersFormatted: '15.06%',
      percentageOfTotalRevenueFormatted: '12.38%',
    };

    const metadata: CustomerRetentionMetadataDto = {
      ruleVersion: 'US-52_CANONICAL',
      evaluationScope: 'CUMULATIVE_LIFETIME',
      zeroPiiCertified: true,
    };

    const dto = new CustomerRetentionResponseDto();
    dto.period = period;
    dto.totalIdentifiedCustomers = 530;
    dto.oneTimeBuyers = oneTimeBuyers;
    dto.repeatBuyers = repeatBuyers;
    dto.repeatCustomerRate = 35.47;
    dto.unidentifiedSales = unidentifiedSales;
    dto.anonymousSales = unidentifiedSales;
    dto.metadata = metadata;

    expect(dto.totalIdentifiedCustomers).toBe(530);
    expect(dto.oneTimeBuyers.count).toBe(342);
    expect(dto.repeatBuyers.count).toBe(188);
    expect(dto.repeatCustomerRate).toBe(35.47);
    expect(dto.period.branchId).toBe('branch-uuid-1');
    expect(dto.unidentifiedSales.orderCount).toBe(94);
    expect(dto.unidentifiedSales.totalRevenue).toBe(4825.5);
    expect(dto.metadata?.zeroPiiCertified).toBe(true);
  });

  it('debe admitir valores null en tasas cuando no existen clientes identificados (período vacío)', () => {
    const dto = new CustomerRetentionResponseDto();
    dto.period = {
      startDate: '2026-10-15T00:00:00.000Z',
      endDate: '2026-10-16T00:00:00.000Z',
      timezone: 'America/El_Salvador',
      branchId: null,
    };
    dto.totalIdentifiedCustomers = 0;
    dto.oneTimeBuyers = {
      count: 0,
      percentage: null,
      percentageFormatted: '0.00%',
    };
    dto.repeatBuyers = {
      count: 0,
      percentage: null,
      percentageFormatted: '0.00%',
    };
    dto.repeatCustomerRate = null;
    dto.unidentifiedSales = {
      orderCount: 0,
      totalRevenue: 0.0,
      percentageOfTotalOrders: null,
      percentageOfTotalRevenue: null,
      percentageOfTotalOrdersFormatted: '0.00%',
      percentageOfTotalRevenueFormatted: '0.00%',
    };

    expect(dto.totalIdentifiedCustomers).toBe(0);
    expect(dto.repeatCustomerRate).toBeNull();
    expect(dto.oneTimeBuyers.percentage).toBeNull();
    expect(dto.repeatBuyers.percentage).toBeNull();
    expect(dto.oneTimeBuyers.percentageFormatted).toBe('0.00%');
    expect(dto.repeatBuyers.percentageFormatted).toBe('0.00%');
  });
});
