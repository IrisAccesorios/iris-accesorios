import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  SalesChannelsRepository,
  SalesChannelsQueryOptions,
  RawSalesChannelCteRow,
} from './sales-channels.repository';
import { SalesChannelType } from '../interfaces/sales-fact.interface';

describe('SalesChannelsRepository - Agregación por Canal, Deduplicación y Servicios POS', () => {
  let repository: SalesChannelsRepository;
  let mockDataSource: Partial<DataSource>;
  let queryMock: jest.Mock;

  beforeEach(() => {
    queryMock = jest.fn();
    mockDataSource = {
      query: queryMock,
    };
    repository = new SalesChannelsRepository(mockDataSource as DataSource);
  });

  it('termina el SELECT final con un solo JOIN de reembolsos y sin SQL detrás del punto y coma', () => {
    const sql = SalesChannelsRepository.SALES_CHANNELS_CTE_SQL;
    const join = 'LEFT JOIN aggregated_refunds ar ON ar.channel = cu.channel';
    expect(sql.split(join)).toHaveLength(2);
    expect(sql).toMatch(/LEFT JOIN aggregated_refunds ar ON ar\.channel = cu\.channel\s+ORDER BY/);
    expect(sql.trim().replace(/;$/, '')).not.toContain(';');
  });

  it('usa los valores del enum orders_delivery_method_enum al clasificar capturas y reembolsos', () => {
    const sql = SalesChannelsRepository.SALES_CHANNELS_CTE_SQL;
    // En orders.delivery_method: HOME_DELIVERY y PICKUP (no STORE_PICKUP).
    // STORE_PICKUP corresponde exclusivamente a order_deliveries.delivery_type.
    const deliveryMethodPredicate =
      "o.delivery_method IN ('HOME_DELIVERY', 'PICKUP')";
    expect(sql.split(deliveryMethodPredicate)).toHaveLength(3);
    expect(sql).not.toMatch(
      /o\.delivery_method\s+IN\s*\([^)]*'STORE_PICKUP'/,
    );
  });

  describe('1. Estructura de Consulta CTE y Prevención de Explosión Cartesiana', () => {
    it('debe formular la consulta SQL con CTEs preagregados y parámetros vinculados correctamente', async () => {
      const mockRows: RawSalesChannelCteRow[] = [
        {
          channel: 'ONLINE',
          salesCount: 120,
          grossRevenue: '15000.00',
          refundsCount: 2,
          refundAmount: '200.00',
          netRevenue: '14800.00',
          productRevenue: '14000.00',
          serviceRevenue: '1000.00',
          physicalUnits: 300,
          serviceUnits: 50,
        },
        {
          channel: 'PHYSICAL',
          salesCount: 45,
          grossRevenue: '5500.00',
          refundsCount: 1,
          refundAmount: '100.00',
          netRevenue: '5400.00',
          productRevenue: '4800.00',
          serviceRevenue: '700.00',
          physicalUnits: 90,
          serviceUnits: 15,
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
      ];

      queryMock.mockResolvedValue(mockRows);

      const options: SalesChannelsQueryOptions = {
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T00:00:00.000Z'),
        branchId: '00000000-0000-0000-0000-000000000001',
        baseCurrency: 'USD',
      };

      const result = await repository.getSalesChannelsConsolidated(options);

      expect(queryMock).toHaveBeenCalledTimes(1);
      const [sql, params] = queryMock.mock.calls[0];

      // Verificación de CTEs indispensables para evitar el producto cartesiano
      expect(sql).toContain('WITH captured_payments_cte AS');
      expect(sql).toContain('refunded_payments_cte AS');
      expect(sql).toContain('order_items_partition_cte AS');
      expect(sql).toContain('captured_transactions AS');
      expect(sql).toContain('refunded_transactions AS');
      expect(sql).toContain('COUNT(DISTINCT ct.transaction_id)');

      // Parámetros SQL
      expect(params[0]).toEqual(options.startUtc);
      expect(params[1]).toEqual(options.endUtcExclusive);
      expect(params[2]).toBe('USD');
      expect(params[3]).toBe('00000000-0000-0000-0000-000000000001');

      // Verificación de resultados consolidados
      expect(result.online.channel).toBe(SalesChannelType.ONLINE);
      expect(result.online.salesCount).toBe(120);
      expect(result.online.grossRevenue).toBe('15000.00');
      expect(result.online.refunds).toBe('200.00');
      expect(result.online.netRevenue).toBe('14800.00');
      expect(result.online.percentageOfTotal).toBe(73.27); // 14800 / 20200 = 73.267... -> 73.27%

      expect(result.pos.channel).toBe(SalesChannelType.PHYSICAL);
      expect(result.pos.salesCount).toBe(45);
      expect(result.pos.grossRevenue).toBe('5500.00');
      expect(result.pos.refunds).toBe('100.00');
      expect(result.pos.netRevenue).toBe('5400.00');
      expect(result.pos.percentageOfTotal).toBe(26.73); // 5400 / 20200 = 26.732... -> 26.73%

      expect(result.unknown.channel).toBe(SalesChannelType.UNKNOWN);
      expect(result.unknown.salesCount).toBe(0);
      expect(result.unknown.percentageOfTotal).toBe(0.0);

      expect(result.totalNetRevenue).toBe('20200.00');
      expect(result.totalGrossRevenue).toBe('20500.00');
      expect(result.totalRefunds).toBe('300.00');
      expect(result.totalTransactionsCount).toBe(165);
      expect(result.isReconciled).toBe(true);
      expect(result.isPeriodEmpty).toBe(false);
    });
  });

  describe('2. Inclusión de Servicios POS sin Alterar Inventario', () => {
    it('debe sumar los servicios POS al ingreso neto y registrar explícitamente las unidades de servicio separadas de las físicas', async () => {
      const mockRows: RawSalesChannelCteRow[] = [
        {
          channel: 'ONLINE',
          salesCount: 10,
          grossRevenue: '1000.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '1000.00',
          productRevenue: '1000.00',
          serviceRevenue: '0.00',
          physicalUnits: 20,
          serviceUnits: 0,
        },
        {
          channel: 'PHYSICAL',
          salesCount: 8,
          grossRevenue: '2500.00', // $2000 en mercancías + $500 en servicios (instalación/garantía)
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '2500.00',
          productRevenue: '2000.00',
          serviceRevenue: '500.00',
          physicalUnits: 15, // Solo 15 unidades físicas afectan stock en almacén
          serviceUnits: 8, // 8 servicios intangibles comercializados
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
      ];

      queryMock.mockResolvedValue(mockRows);

      const options: SalesChannelsQueryOptions = {
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-15T00:00:00.000Z'),
      };

      const result = await repository.getSalesChannelsConsolidated(options);

      // Verificación de integridad financiera del canal físico
      expect(result.pos.netRevenue).toBe('2500.00'); // Suma total ingresada
      expect(result.pos.productRevenue).toBe('2000.00');
      expect(result.pos.serviceRevenue).toBe('500.00');

      // Verificación de aislamiento de existencias
      expect(result.pos.physicalUnitsCount).toBe(15); // Afectan inventario
      expect(result.pos.serviceUnitsCount).toBe(8); // Exentas de Kardex
    });
  });

  describe('3. Deducción de Reembolsos y Tratamiento de Períodos Vacíos', () => {
    it('debe retornar ceros absolutos y marcar isPeriodEmpty cuando no hay transacciones', async () => {
      queryMock.mockResolvedValue([]);

      const options: SalesChannelsQueryOptions = {
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-02T00:00:00.000Z'),
      };

      const result = await repository.getSalesChannelsConsolidated(options);

      expect(result.isPeriodEmpty).toBe(true);
      expect(result.totalNetRevenue).toBe('0.00');
      expect(result.totalGrossRevenue).toBe('0.00');
      expect(result.totalRefunds).toBe('0.00');
      expect(result.online.percentageOfTotal).toBe(0.0);
      expect(result.pos.percentageOfTotal).toBe(0.0);
      expect(result.unknown.percentageOfTotal).toBe(0.0);
    });

    it('debe transformar correctamente el resultado al DTO SalesChannelsDto', async () => {
      const mockRows: RawSalesChannelCteRow[] = [
        {
          channel: 'ONLINE',
          salesCount: 50,
          grossRevenue: '5000.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '5000.00',
          productRevenue: '5000.00',
          serviceRevenue: '0.00',
          physicalUnits: 80,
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
      ];

      queryMock.mockResolvedValue(mockRows);

      const consolidated = await repository.getSalesChannelsConsolidated({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-31T00:00:00.000Z'),
      });

      const dto = repository.toSalesChannelsDto(consolidated);

      expect(dto.online.revenue).toBe(5000.0);
      expect(dto.online.salesCount).toBe(50);
      expect(dto.online.percentageOfTotal).toBe(100.0);

      expect(dto.pos.revenue).toBe(0.0);
      expect(dto.pos.salesCount).toBe(0);
      expect(dto.pos.percentageOfTotal).toBe(0.0);

      expect(dto.unknown.revenue).toBe(0.0);
      expect(dto.unknown.salesCount).toBe(0);
      expect(dto.unknown.percentageOfTotal).toBe(0.0);
    });

    it('debe lanzar BadRequestException si startUtc >= endUtcExclusive', async () => {
      await expect(
        repository.getSalesChannelsConsolidated({
          startUtc: new Date('2026-10-15T00:00:00.000Z'),
          endUtcExclusive: new Date('2026-10-10T00:00:00.000Z'),
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
