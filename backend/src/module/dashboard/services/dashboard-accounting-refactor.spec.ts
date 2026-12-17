import { DataSource } from 'typeorm';
import Decimal from 'decimal.js';
import { DashboardSummaryRepository } from '../repositories/dashboard-summary.repository';
import { TopProductsRepository } from '../repositories/top-products.repository';
import { SalesChannelsRepository } from '../repositories/sales-channels.repository';
import { SalesOverTimeRepository } from '../repositories/sales-over-time.repository';
import { DashboardGranularity } from '../enums/dashboard.enums';
import { TaxRegime } from '../services/financial-aggregation.service';
import { SalesChannelType } from '../interfaces/sales-fact.interface';

describe('Dashboard Accounting Refactor & Consistency Acceptance Tests', () => {
  let mockDataSource: Partial<DataSource>;
  let queryMock: jest.Mock;

  beforeEach(() => {
    queryMock = jest.fn();
    mockDataSource = {
      query: queryMock,
      getRepository: jest.fn(),
    };
  });

  describe('Criterio 1: Cancelar un pedido sin pagar no genera reembolso ni reduce ingresos', () => {
    it('debe mantener ingresos y reembolsos en 0 cuando un pedido es cancelado antes de pagar', async () => {
      queryMock.mockResolvedValue([
        {
          salesCount: 0,
          collectedGross: '0.00',
          discounts: '0.00',
          deliveryCosts: '0.00',
          refundsCount: 0,
          refunds: '0.00',
        },
      ]);

      const repo = new DashboardSummaryRepository(mockDataSource as DataSource);
      const result = await repo.getFinancialSummary({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T00:00:00.000Z'),
      });

      expect(result.salesCount).toBe(0);
      expect(result.collectedGross).toBe('0.00');
      expect(result.refunds).toBe('0.00');
      expect(result.netRevenue).toBe('0.00');
      expect(result.isPeriodEmpty).toBe(true);
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('Criterio 2: Cobrar y reembolsar totalmente una venta en el mismo período aporta $0 netos', () => {
    it('debe computar exactamente $0.00 netos cuando el cobro y la devolución ocurren en la misma ventana', async () => {
      queryMock.mockResolvedValue([
        {
          salesCount: 1,
          collectedGross: '150.00',
          discounts: '0.00',
          deliveryCosts: '0.00',
          refundsCount: 1,
          refunds: '150.00',
        },
      ]);

      const repo = new DashboardSummaryRepository(mockDataSource as DataSource);
      const result = await repo.getFinancialSummary({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T00:00:00.000Z'),
      });

      expect(result.collectedGross).toBe('150.00');
      expect(result.refunds).toBe('150.00');
      expect(result.netRevenue).toBe('0.00');
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('Criterio 3: Reembolsar en el período actual una venta de un período anterior refleja la deducción una sola vez', () => {
    it('debe registrar el reembolso como deducción neta en el período de la devolución', async () => {
      queryMock.mockResolvedValue([
        {
          salesCount: 0,
          collectedGross: '0.00',
          discounts: '0.00',
          deliveryCosts: '0.00',
          refundsCount: 1,
          refunds: '80.00',
        },
      ]);

      const repo = new DashboardSummaryRepository(mockDataSource as DataSource);
      const result = await repo.getFinancialSummary({
        startUtc: new Date('2026-11-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-12-01T00:00:00.000Z'),
      });

      expect(result.collectedGross).toBe('0.00');
      expect(result.refunds).toBe('80.00');
      expect(result.netRevenue).toBe('-80.00');
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('Criterio 4: Vender un producto con descuento no duplica el descuento ni suma porcentajes como importes', () => {
    it('no debe deducir discount_total nuevamente de cobros netos ya descontados', async () => {
      // Venta con precio de lista $100, descuento $15, cobrado neto $85
      queryMock.mockResolvedValue([
        {
          salesCount: 1,
          collectedGross: '85.00',
          discounts: '15.00',
          deliveryCosts: '0.00',
          refundsCount: 0,
          refunds: '0.00',
        },
      ]);

      const repo = new DashboardSummaryRepository(mockDataSource as DataSource);
      const result = await repo.getFinancialSummary({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T00:00:00.000Z'),
        taxRegime: TaxRegime.TAX_INCLUDED,
        taxRate: '0.13',
      });

      // El monto neto devengado debe ser 85.00, sin volver a restar los 15.00 de descuento
      expect(result.collectedGross).toBe('85.00');
      expect(result.discounts).toBe('15.00');
      expect(result.netRevenue).toBe('85.00');
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('Criterio 5: Reembolsar una unidad de un pedido cancelado y vender otra unidad del mismo producto en el mismo período refleja 1 unidad vendida en el ranking', () => {
    it('debe devolver 1 unidad vendida neta y utilizar kind como criterio principal', async () => {
      // Orden 1: 1 unidad capturada y reembolsada (neto 0). Orden 2: 1 unidad capturada activa (neto 1).
      queryMock.mockResolvedValue([
        {
          productId: 'prod-uuid-001',
          productName: 'Producto Sin SKU Asociado',
          sku: null,
          unitsSold: 1,
          netSales: '50.00',
          currentStock: 12,
        },
      ]);

      const repo = new TopProductsRepository(mockDataSource as DataSource);
      const results = await repo.getTopProducts({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T00:00:00.000Z'),
      });

      expect(results).toHaveLength(1);
      expect(results[0].unitsSold).toBe(1);
      expect(results[0].netQuantity).toBe(1);
      expect(results[0].netSales).toBe('50.00');

      // Verifica que la consulta SQL usa kind = 'PRODUCT' y no excluye items por sku o inventory_id
      const [sql] = queryMock.mock.calls[0];
      expect(sql).toContain("COALESCE(oi.kind, 'PRODUCT') = 'PRODUCT'");
      expect(sql).not.toContain('p.inventory_id IS NOT NULL');
    });
  });

  describe('Criterio 6: Las ventas web (invitados y registrados) se agrupan en ONLINE y las de Sale (POS) en tienda física', () => {
    it('debe clasificar correctamente ONLINE y PHYSICAL reportando porcentaje monetario y operativo', async () => {
      queryMock.mockResolvedValue([
        {
          channel: 'ONLINE',
          salesCount: 8,
          grossRevenue: '800.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '800.00',
          productRevenue: '800.00',
          serviceRevenue: '0.00',
          physicalUnits: 10,
          serviceUnits: 0,
        },
        {
          channel: 'PHYSICAL',
          salesCount: 2,
          grossRevenue: '200.00',
          refundsCount: 0,
          refundAmount: '0.00',
          netRevenue: '200.00',
          productRevenue: '200.00',
          serviceRevenue: '0.00',
          physicalUnits: 3,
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

      const repo = new SalesChannelsRepository(mockDataSource as DataSource);
      const consolidated = await repo.getSalesChannelsConsolidated({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T00:00:00.000Z'),
      });

      const dto = repo.toSalesChannelsDto(consolidated);

      expect(dto.online.revenue).toBe(800.0);
      expect(dto.online.salesCount).toBe(8);
      expect(dto.online.percentageOfTotal).toBe(80.0); // 800 / 1000 = 80% monetario
      expect(dto.online.salesCountPercentage).toBe(80.0); // 8 / 10 = 80% operativo

      expect(dto.pos.revenue).toBe(200.0);
      expect(dto.pos.salesCount).toBe(2);
      expect(dto.pos.percentageOfTotal).toBe(20.0); // 200 / 1000 = 20% monetario
      expect(dto.pos.salesCountPercentage).toBe(20.0); // 2 / 10 = 20% operativo
    });
  });

  describe('Criterio 7: La suma de los puntos de la gráfica temporal coincide con el total de la tarjeta de ingresos netos', () => {
    it('debe cuadrar exactamente al centavo la suma de la serie con el ingreso neto reportado en el summary', async () => {
      const mockQueryBuilder = {
        innerJoin: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([
          {
            timeBucket: '2026-10-01 00:00:00',
            revenue: '120.50',
            salesCount: '2',
          },
          {
            timeBucket: '2026-10-02 00:00:00',
            revenue: '230.50',
            salesCount: '3',
          },
          {
            timeBucket: '2026-10-03 00:00:00',
            revenue: '149.00',
            salesCount: '1',
          },
        ]),
      };

      (mockDataSource as any).getRepository = jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
      });

      const timeSeriesRepo = new SalesOverTimeRepository(
        mockDataSource as DataSource,
      );
      const timeSeriesResult = await timeSeriesRepo.getSalesOverTime({
        startUtc: new Date('2026-10-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-04T06:00:00.000Z'),
        granularity: DashboardGranularity.DAY,
      });

      // Suma de puntos temporales
      const pointsTotalRevenue = timeSeriesResult.points.reduce(
        (sum, p) => new Decimal(sum).plus(new Decimal(p.revenue)).toNumber(),
        0,
      );

      // Total esperado: 120.50 + 230.50 + 149.00 = 500.00
      expect(pointsTotalRevenue).toBe(500.0);
      expect(timeSeriesResult.totalRevenue).toBe(500.0);
    });
  });
});
