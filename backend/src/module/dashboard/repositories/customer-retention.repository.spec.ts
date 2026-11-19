import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  CustomerRetentionRepository,
  CustomerRetentionQueryOptions,
  RawCustomerRetentionCteRow,
} from './customer-retention.repository';

describe('CustomerRetentionRepository - Agregación Optimizada y Manejo de Denominador Cero', () => {
  let repository: CustomerRetentionRepository;
  let mockDataSource: Partial<DataSource>;
  let queryMock: jest.Mock;

  beforeEach(() => {
    queryMock = jest.fn();
    mockDataSource = {
      query: queryMock,
    };
    repository = new CustomerRetentionRepository(mockDataSource as DataSource);
  });

  describe('1. Estructura de la Consulta SQL y Prevención de Explosión Cartesiana', () => {
    it('debe ejecutar la consulta CTE con parámetros correctos y sin JOIN a order_items', async () => {
      const mockRawRow: RawCustomerRetentionCteRow = {
        unique_purchase_customers: 65,
        repeat_customers: 35,
        total_identified_customers: 100,
        anonymous_orders_count: 20,
        anonymous_revenue: '1200.00',
        total_orders_count: 120,
        total_revenue: '8000.00',
      };
      queryMock.mockResolvedValue([mockRawRow]);

      const options: CustomerRetentionQueryOptions = {
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T00:00:00.000Z'),
        branchId: '00000000-0000-0000-0000-000000000001',
      };

      const result = await repository.getCustomerRetention(options);

      expect(queryMock).toHaveBeenCalledTimes(1);
      const [sql, params] = queryMock.mock.calls[0];

      // Verificación de CTEs indispensables
      expect(sql).toContain('WITH period_captures AS');
      expect(sql).toContain('period_refunds AS');
      expect(sql).toContain('period_orders AS');
      expect(sql).toContain('customer_net_activity AS');
      expect(sql).toContain('cohort_loyalty_summary AS');
      expect(sql).toContain('anonymous_sales_summary AS');

      // Verificación estricta: NO debe hacer JOIN a order_items
      expect(sql).not.toContain('order_items');

      // Verificación de imputación por pagos aprobados y exclusión de canceladas
      expect(sql).toContain("p.status = 'APPROVED'");
      expect(sql).toContain("o.status != 'CANCELLED'");

      // Parámetros vinculados
      expect(params[0]).toEqual(options.startUtc);
      expect(params[1]).toEqual(options.endUtcExclusive);
      expect(params[2]).toEqual(options.branchId);

      // Verificación de métricas
      expect(result.uniquePurchaseCustomers).toBe(65);
      expect(result.repeatCustomers).toBe(35);
      expect(result.totalIdentifiedCustomers).toBe(100);
      expect(result.uniquePurchaseRate).toBe(65.0);
      expect(result.repeatCustomerRate).toBe(35.0);
      expect(result.uniquePurchaseRateFormatted).toBe('65.00%');
      expect(result.repeatCustomerRateFormatted).toBe('35.00%');
      expect(result.isPeriodEmpty).toBe(false);

      // Métricas de ventas anónimas
      expect(result.anonymousSales.orderCount).toBe(20);
      expect(result.anonymousSales.totalRevenue).toBe('1200.00');
      expect(result.anonymousSales.percentageOfTotalOrders).toBe(16.67);
      expect(result.anonymousSales.percentageOfTotalOrdersFormatted).toBe(
        '16.67%',
      );
      expect(result.anonymousSales.percentageOfTotalRevenue).toBe(15.0);
      expect(result.anonymousSales.percentageOfTotalRevenueFormatted).toBe(
        '15.00%',
      );
    });
  });

  describe('2. Manejo Seguro de Denominador Cero (Zero Denominator Protection)', () => {
    it('debe devolver null y cadenas 0.00% cuando no existen clientes identificados en el período', async () => {
      const mockEmptyRow: RawCustomerRetentionCteRow = {
        unique_purchase_customers: 0,
        repeat_customers: 0,
        total_identified_customers: 0,
        anonymous_orders_count: 5,
        anonymous_revenue: '300.00',
        total_orders_count: 5,
        total_revenue: '300.00',
      };
      queryMock.mockResolvedValue([mockEmptyRow]);

      const options: CustomerRetentionQueryOptions = {
        startUtc: new Date('2026-10-15T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-16T00:00:00.000Z'),
      };

      const result = await repository.getCustomerRetention(options);

      expect(result.totalIdentifiedCustomers).toBe(0);
      expect(result.uniquePurchaseCustomers).toBe(0);
      expect(result.repeatCustomers).toBe(0);

      // Denominador cero manejado de forma matemáticamente controlada (sin NaN ni excepciones)
      expect(result.uniquePurchaseRate).toBeNull();
      expect(result.repeatCustomerRate).toBeNull();
      expect(result.uniquePurchaseRateFormatted).toBe('0.00%');
      expect(result.repeatCustomerRateFormatted).toBe('0.00%');
      expect(result.isPeriodEmpty).toBe(true);

      // Ventas anónimas se mantienen activas
      expect(result.anonymousSales.orderCount).toBe(5);
      expect(result.anonymousSales.percentageOfTotalOrders).toBe(100.0);
      expect(result.anonymousSales.percentageOfTotalOrdersFormatted).toBe(
        '100.00%',
      );
    });

    it('debe manejar períodos totalmente vacíos (sin órdenes identificadas ni anónimas)', async () => {
      const mockAllZeroRow: RawCustomerRetentionCteRow = {
        unique_purchase_customers: 0,
        repeat_customers: 0,
        total_identified_customers: 0,
        anonymous_orders_count: 0,
        anonymous_revenue: '0.00',
        total_orders_count: 0,
        total_revenue: '0.00',
      };
      queryMock.mockResolvedValue([mockAllZeroRow]);

      const result = await repository.getCustomerRetention({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-02T00:00:00.000Z'),
      });

      expect(result.isPeriodEmpty).toBe(true);
      expect(result.uniquePurchaseRate).toBeNull();
      expect(result.repeatCustomerRate).toBeNull();
      expect(result.anonymousSales.percentageOfTotalOrders).toBeNull();
      expect(result.anonymousSales.percentageOfTotalRevenue).toBeNull();
      expect(result.anonymousSales.percentageOfTotalOrdersFormatted).toBe(
        '0.00%',
      );
      expect(result.anonymousSales.percentageOfTotalRevenueFormatted).toBe(
        '0.00%',
      );
    });
  });

  describe('3. Precisión Numérica y Redondeo Financiero', () => {
    it('debe redondear tasas porcentuales con modo ROUND_HALF_UP exacto', async () => {
      // 1 de 3 = 33.3333...% -> 33.33%
      // 2 de 3 = 66.6666...% -> 66.67%
      const mockRow: RawCustomerRetentionCteRow = {
        unique_purchase_customers: 1,
        repeat_customers: 2,
        total_identified_customers: 3,
        anonymous_orders_count: 0,
        anonymous_revenue: '0.00',
        total_orders_count: 3,
        total_revenue: '300.00',
      };
      queryMock.mockResolvedValue([mockRow]);

      const result = await repository.getCustomerRetention({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-10T00:00:00.000Z'),
      });

      expect(result.uniquePurchaseRate).toBe(33.33);
      expect(result.repeatCustomerRate).toBe(66.67);
      expect(result.uniquePurchaseRateFormatted).toBe('33.33%');
      expect(result.repeatCustomerRateFormatted).toBe('66.67%');
    });
  });

  describe('4. Validaciones de Rango de Fechas y Prevención Anti-DoS', () => {
    it('debe rechazar rangos temporales invertidos (startUtc >= endUtcExclusive)', async () => {
      const startUtc = new Date('2026-10-20T00:00:00.000Z');
      const endUtcExclusive = new Date('2026-10-10T00:00:00.000Z');

      await expect(
        repository.getCustomerRetention({ startUtc, endUtcExclusive }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar fechas inválidas (NaN)', async () => {
      await expect(
        repository.getCustomerRetention({
          startUtc: new Date('invalid-date'),
          endUtcExclusive: new Date('2026-10-10T00:00:00.000Z'),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar consultas que superen el límite Anti-DoS de 366 días', async () => {
      const startUtc = new Date('2024-01-01T00:00:00.000Z');
      const endUtcExclusive = new Date('2025-02-15T00:00:00.000Z');

      await expect(
        repository.getCustomerRetention({ startUtc, endUtcExclusive }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
