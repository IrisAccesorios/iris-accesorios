import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  DashboardSummaryRepository,
  FinancialSummaryQueryOptions,
} from './dashboard-summary.repository';
import { TaxRegime } from '../services/financial-aggregation.service';

describe('DashboardSummaryRepository - CTE Optimizado y Preagregación', () => {
  let repository: DashboardSummaryRepository;
  let mockDataSource: Partial<DataSource>;
  let queryMock: jest.Mock;

  beforeEach(() => {
    queryMock = jest.fn();
    mockDataSource = {
      query: queryMock,
    };
    repository = new DashboardSummaryRepository(mockDataSource as DataSource);
  });

  it('usa la columna física orderId de order_items y conserva el alias de CTE', () => {
    const sql = DashboardSummaryRepository.SUMMARY_CTE_SQL;
    expect(sql).toContain('oi."orderId" AS order_id');
    expect(sql).toContain('WHERE oi."orderId" IN');
    expect(sql).toContain('GROUP BY oi."orderId"');
    expect(sql).not.toContain('oi.order_id');
  });

  describe('1. Conteo de Ventas Únicas y Prevención de Explosión Cartesiana', () => {
    it('debe ejecutar la consulta CTE con COUNT(DISTINCT transaction_id) y preagregación en subconsultas', async () => {
      queryMock.mockResolvedValue([
        {
          salesCount: 15,
          collectedGross: '2500.50',
          discounts: '120.00',
          deliveryCosts: '50.00',
          refundsCount: 1,
          refunds: '80.00',
        },
      ]);

      const options: FinancialSummaryQueryOptions = {
        startUtc: new Date('2026-10-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T06:00:00.000Z'),
        branchId: 'branch-uuid-san-salvador',
        baseCurrency: 'USD',
        taxRegime: TaxRegime.TAX_INCLUDED,
        taxRate: '0.13',
      };

      const result = await repository.getFinancialSummary(options);

      // Verificación de invocación SQL
      expect(queryMock).toHaveBeenCalledTimes(1);
      const [sql, params] = queryMock.mock.calls[0];

      // Verificación de estructura CTE y prevención de explosión cartesiana
      expect(sql).toContain('WITH captured_cte AS');
      expect(sql).toContain('refunded_cte AS');
      expect(sql).toContain('order_items_disc_cte AS');
      expect(sql).toContain('pos_sales_summary AS');
      expect(sql).toContain('COUNT(DISTINCT cs.transaction_id)');
      expect(sql).toContain('p.approved_at >= $1');
      expect(sql).toContain('p.approved_at < $2');

      // Parámetros correctos pasados a la consulta
      expect(params[0]).toEqual(options.startUtc);
      expect(params[1]).toEqual(options.endUtcExclusive);
      expect(params[2]).toBe('USD');
      expect(params[3]).toBe('branch-uuid-san-salvador');

      // Verificación de resultados procesados con exactitud decimal
      expect(result.salesCount).toBe(15);
      expect(result.collectedGross).toBe('2500.50');
      expect(result.refunds).toBe('80.00');
      expect(result.discounts).toBe('120.00');
      expect(result.deliveryCosts).toBe('50.00');
      expect(typeof result.tax).toBe('string');
      expect(typeof result.netRevenue).toBe('string');
      expect(result.refundsCount).toBe(1);
      expect(result.isPeriodEmpty).toBe(false);
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('2. Tratamiento de Devoluciones y Deducción de Contra-Ingreso', () => {
    it('debe restar las devoluciones efectivas acreditadas de la ventana contable sin afectar períodos ajenos', async () => {
      // Simula venta de $500 y devolución de $100 aprobada en este período
      queryMock.mockResolvedValue([
        {
          salesCount: 5,
          collectedGross: '500.00',
          discounts: '0.00',
          deliveryCosts: '0.00',
          refundsCount: 1,
          refunds: '100.00',
        },
      ]);

      const options: FinancialSummaryQueryOptions = {
        startUtc: new Date('2026-10-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T06:00:00.000Z'),
        taxRegime: TaxRegime.TAX_EXCLUDED,
        taxRate: '0.00', // Sin impuestos para verificar la resta directa
      };

      const result = await repository.getFinancialSummary(options);

      expect(result.collectedGross).toBe('500.00');
      expect(result.refunds).toBe('100.00');
      // netRevenue = 500.00 - 100.00 = 400.00
      expect(result.netRevenue).toBe('400.00');
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('3. Manejo Robusto de Períodos Vacíos', () => {
    it('debe retornar explícitamente salesCount = 0 y netRevenue = "0.00" cuando no existan transacciones', async () => {
      // PostgreSQL devuelve fila vacía o nula si no hubo transacciones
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

      const options: FinancialSummaryQueryOptions = {
        startUtc: new Date('2026-03-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-03-02T06:00:00.000Z'),
      };

      const result = await repository.getFinancialSummary(options);

      expect(result.salesCount).toBe(0);
      expect(result.collectedGross).toBe('0.00');
      expect(result.refunds).toBe('0.00');
      expect(result.discounts).toBe('0.00');
      expect(result.tax).toBe('0.00');
      expect(result.netRevenue).toBe('0.00');
      expect(result.isPeriodEmpty).toBe(true);
      expect(result.isReconciled).toBe(true);
    });

    it('debe manejar respuestas vacías [] de la base de datos retornando estructura segura en ceros', async () => {
      queryMock.mockResolvedValue([]);

      const options: FinancialSummaryQueryOptions = {
        startUtc: new Date('2026-01-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-01-02T06:00:00.000Z'),
      };

      const result = await repository.getFinancialSummary(options);

      expect(result.salesCount).toBe(0);
      expect(result.collectedGross).toBe('0.00');
      expect(result.netRevenue).toBe('0.00');
      expect(result.isPeriodEmpty).toBe(true);
    });
  });

  describe('4. Validación de Límites Temporales', () => {
    it('debe lanzar BadRequestException si la cronología de fechas está invertida', async () => {
      const start = new Date('2026-10-15T00:00:00Z');
      const endInverted = new Date('2026-10-10T00:00:00Z');

      await expect(
        repository.getFinancialSummary({
          startUtc: start,
          endUtcExclusive: endInverted,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
