import { DataSource } from 'typeorm';
import Decimal from 'decimal.js';
import {
  DashboardSummaryRepository,
  FinancialSummaryQueryOptions,
  RawFinancialSummaryCteRow,
} from './repositories/dashboard-summary.repository';
import { TaxRegime } from './services/financial-aggregation.service';
import {
  COMPLEX_FINANCIAL_FIXTURES,
  FinancialFixturesDataset,
  PaymentFixture,
  OrderFixture,
} from './fixtures/dashboard-summary.fixtures';
import { PaymentStatus } from '../payments/enums/payment-status.enum';
import { OrderStatus } from '../orders/enums/order-status.enum';

/**
 * Motor de Simulación y Conciliación SQL Manual.
 * Reproduce de forma independiente y determinista la semántica exacta del CTE de PostgreSQL
 * directamente sobre los fixtures en memoria para auditar y verificar el repositorio.
 */
class ManualSqlReconciler {
  public static execute(
    dataset: FinancialFixturesDataset,
    options: {
      startUtc: Date;
      endUtcExclusive: Date;
      baseCurrency?: string;
      branchId?: string | null;
      orderFilter?: (ord: OrderFixture) => boolean;
      paymentFilter?: (p: PaymentFixture) => boolean;
    },
  ): RawFinancialSummaryCteRow {
    const baseCurr = (options.baseCurrency ?? 'USD').toUpperCase();

    // 1. captured_cte: pagos APPROVED en la ventana temporal agrupados por (order_id, transaction_id)
    const capturedMap = new Map<
      string,
      { orderId: string; transactionId: string; totalCaptured: Decimal }
    >();

    for (const p of dataset.payments) {
      if (options.paymentFilter && !options.paymentFilter(p)) continue;
      if (p.status !== PaymentStatus.APPROVED) continue;
      if (!p.approvedAt) continue;
      if (
        p.approvedAt.getTime() < options.startUtc.getTime() ||
        p.approvedAt.getTime() >= options.endUtcExclusive.getTime()
      )
        continue;
      if (p.currency.toUpperCase() !== baseCurr) continue;

      const txId =
        p.transactionId && p.transactionId.trim() !== ''
          ? p.transactionId.trim()
          : p.id;
      const groupKey = `${p.orderId}::${txId}`;

      const existing = capturedMap.get(groupKey);
      if (existing) {
        existing.totalCaptured = existing.totalCaptured.plus(
          new Decimal(p.amount),
        );
      } else {
        capturedMap.set(groupKey, {
          orderId: p.orderId,
          transactionId: txId,
          totalCaptured: new Decimal(p.amount),
        });
      }
    }

    // 2. refunded_cte: pagos REFUNDED en la ventana temporal agrupados por (order_id, transaction_id)
    const refundedMap = new Map<
      string,
      { orderId: string; transactionId: string; totalRefunded: Decimal }
    >();

    for (const p of dataset.payments) {
      if (options.paymentFilter && !options.paymentFilter(p)) continue;
      if (p.status !== PaymentStatus.REFUNDED) continue;
      if (!p.refundedAt) continue;
      if (
        p.refundedAt.getTime() < options.startUtc.getTime() ||
        p.refundedAt.getTime() >= options.endUtcExclusive.getTime()
      )
        continue;
      if (p.currency.toUpperCase() !== baseCurr) continue;

      const txId =
        p.transactionId && p.transactionId.trim() !== ''
          ? p.transactionId.trim()
          : p.id;
      const groupKey = `${p.orderId}::${txId}`;

      const existing = refundedMap.get(groupKey);
      if (existing) {
        existing.totalRefunded = existing.totalRefunded.plus(
          new Decimal(p.amount),
        );
      } else {
        refundedMap.set(groupKey, {
          orderId: p.orderId,
          transactionId: txId,
          totalRefunded: new Decimal(p.amount),
        });
      }
    }

    // 3. order_items_disc_cte: Preagregación de descuentos en ítems agrupados por order_id
    const capturedOrderIds = new Set(
      Array.from(capturedMap.values()).map((c) => c.orderId),
    );
    const itemDiscountMap = new Map<string, Decimal>();

    for (const itm of dataset.items) {
      if (!capturedOrderIds.has(itm.orderId)) continue;
      const currentDisc = itemDiscountMap.get(itm.orderId) ?? new Decimal(0);
      itemDiscountMap.set(
        itm.orderId,
        currentDisc.plus(new Decimal(itm.discountSnapshot || 0)),
      );
    }

    // 4. captured_summary: JOIN 1:1 con orders excluyendo CANCELLED y filtrando sucursal
    const deliveryMap = new Map(
      dataset.deliveries.map((d) => [d.orderId, d.branchId]),
    );
    const ordersMap = new Map(dataset.orders.map((o) => [o.id, o]));

    const uniqueCapturedTransactions = new Set<string>();
    let totalGrossDec = new Decimal(0);
    let totalDiscountsDec = new Decimal(0);
    let totalDeliveryDec = new Decimal(0);

    for (const c of capturedMap.values()) {
      const order = ordersMap.get(c.orderId);
      if (!order) continue;
      if (options.orderFilter && !options.orderFilter(order)) continue;
      if (order.status === OrderStatus.CANCELLED) continue; // Exclusión estricta de canceladas

      const branch = deliveryMap.get(c.orderId);
      if (options.branchId && branch !== options.branchId) continue;

      uniqueCapturedTransactions.add(c.transactionId);
      totalGrossDec = totalGrossDec.plus(c.totalCaptured);

      const ordDisc = new Decimal(order.discountTotal || 0);
      const itmDisc = itemDiscountMap.get(c.orderId) ?? new Decimal(0);
      totalDiscountsDec = totalDiscountsDec.plus(ordDisc).plus(itmDisc);

      const delivCost = new Decimal(order.deliveryCost || 0);
      totalDeliveryDec = totalDeliveryDec.plus(delivCost);
    }

    // 5. refunded_summary: conteo y suma de reembolsos
    const uniqueRefundedTransactions = new Set<string>();
    let totalRefundsDec = new Decimal(0);

    for (const r of refundedMap.values()) {
      const order = ordersMap.get(r.orderId);
      if (!order) continue;
      if (options.orderFilter && !options.orderFilter(order)) continue;

      const branch = deliveryMap.get(r.orderId);
      if (options.branchId && branch !== options.branchId) continue;

      uniqueRefundedTransactions.add(r.transactionId);
      totalRefundsDec = totalRefundsDec.plus(r.totalRefunded);
    }

    return {
      salesCount: uniqueCapturedTransactions.size,
      collectedGross: totalGrossDec.toFixed(2),
      discounts: totalDiscountsDec.toFixed(2),
      deliveryCosts: totalDeliveryDec.toFixed(2),
      refundsCount: uniqueRefundedTransactions.size,
      refunds: totalRefundsDec.toFixed(2),
    };
  }
}

describe('Auditoría Integral de Conciliación Financiera (DashboardSummaryRepository)', () => {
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

  describe('1. Caso A: Intentos de Pago Fallidos vs Captura Exitosa', () => {
    it('debe registrar exactamente 1 venta y $150.00 capturado ignorando los 2 intentos fallidos', async () => {
      // Conciliación SQL Manual para Caso A
      const sqlManualRow = ManualSqlReconciler.execute(
        COMPLEX_FINANCIAL_FIXTURES,
        {
          startUtc: COMPLEX_FINANCIAL_FIXTURES.windowStartUtc,
          endUtcExclusive: COMPLEX_FINANCIAL_FIXTURES.windowEndUtcExclusive,
          orderFilter: (o) => o.id === 'ord-case-a',
          paymentFilter: (p) => p.orderId === 'ord-case-a',
        },
      );

      expect(sqlManualRow.salesCount).toBe(1);
      expect(sqlManualRow.collectedGross).toBe('150.00');
      expect(sqlManualRow.refunds).toBe('0.00');

      queryMock.mockResolvedValue([sqlManualRow]);

      const result = await repository.getFinancialSummary({
        startUtc: COMPLEX_FINANCIAL_FIXTURES.windowStartUtc,
        endUtcExclusive: COMPLEX_FINANCIAL_FIXTURES.windowEndUtcExclusive,
      });

      expect(result.salesCount).toBe(1);
      expect(result.collectedGross).toBe('150.00');
      expect(result.refunds).toBe('0.00');
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('2. Caso B: Pedido con Capturas Parciales de Pago (Split Payment)', () => {
    it('debe sumar ambas capturas ($100 + $200 = $300) pero contar como 1 sola venta única', async () => {
      // Conciliación SQL Manual para Caso B
      const sqlManualRow = ManualSqlReconciler.execute(
        COMPLEX_FINANCIAL_FIXTURES,
        {
          startUtc: COMPLEX_FINANCIAL_FIXTURES.windowStartUtc,
          endUtcExclusive: COMPLEX_FINANCIAL_FIXTURES.windowEndUtcExclusive,
          orderFilter: (o) => o.id === 'ord-case-b',
          paymentFilter: (p) => p.orderId === 'ord-case-b',
        },
      );

      // Verificación de invariante cartesiana: 2 capturas en payments -> 1 venta única
      expect(sqlManualRow.salesCount).toBe(1);
      expect(sqlManualRow.collectedGross).toBe('300.00');
      // Descuentos preagregados: $20.00 orden + $10.00 ítem = $30.00
      expect(sqlManualRow.discounts).toBe('30.00');
      expect(sqlManualRow.deliveryCosts).toBe('10.00');

      queryMock.mockResolvedValue([sqlManualRow]);

      const result = await repository.getFinancialSummary({
        startUtc: COMPLEX_FINANCIAL_FIXTURES.windowStartUtc,
        endUtcExclusive: COMPLEX_FINANCIAL_FIXTURES.windowEndUtcExclusive,
      });

      expect(result.salesCount).toBe(1);
      expect(result.collectedGross).toBe('300.00');
      expect(result.discounts).toBe('30.00');
      expect(result.deliveryCosts).toBe('10.00');
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('3. Caso C: Venta con Reverso / Reembolso Parcial Posterior', () => {
    it('debe registrar la venta de $250.00 y restar correctamente la devolución de $50.00', async () => {
      const sqlManualRow = ManualSqlReconciler.execute(
        COMPLEX_FINANCIAL_FIXTURES,
        {
          startUtc: COMPLEX_FINANCIAL_FIXTURES.windowStartUtc,
          endUtcExclusive: COMPLEX_FINANCIAL_FIXTURES.windowEndUtcExclusive,
          orderFilter: (o) => o.id === 'ord-case-c',
          paymentFilter: (p) => p.orderId === 'ord-case-c',
        },
      );

      expect(sqlManualRow.salesCount).toBe(1);
      expect(sqlManualRow.collectedGross).toBe('250.00');
      expect(sqlManualRow.refunds).toBe('50.00');
      expect(sqlManualRow.refundsCount).toBe(1);

      queryMock.mockResolvedValue([sqlManualRow]);

      const result = await repository.getFinancialSummary({
        startUtc: COMPLEX_FINANCIAL_FIXTURES.windowStartUtc,
        endUtcExclusive: COMPLEX_FINANCIAL_FIXTURES.windowEndUtcExclusive,
        taxRegime: TaxRegime.TAX_INCLUDED,
        taxRate: '0.13',
      });

      expect(result.salesCount).toBe(1);
      expect(result.collectedGross).toBe('250.00');
      expect(result.refunds).toBe('50.00');
      expect(result.refundsCount).toBe(1);

      // Verificación de Deducción en Ingreso Neto:
      // netRevenue = 250.00 - 50.00 (refund) = 200.00
      const expectedNetRevenue = new Decimal('250.00')
        .minus(new Decimal('50.00'))
        .toFixed(2);

      expect(result.netRevenue).toBe(expectedNetRevenue);
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('4. Caso D: Pedidos Cancelados Comercial o Técnicamente Rechazados', () => {
    it('debe ignorar al 100% órdenes canceladas, pagos failed y pagos pending', async () => {
      const sqlManualRow = ManualSqlReconciler.execute(
        COMPLEX_FINANCIAL_FIXTURES,
        {
          startUtc: COMPLEX_FINANCIAL_FIXTURES.windowStartUtc,
          endUtcExclusive: COMPLEX_FINANCIAL_FIXTURES.windowEndUtcExclusive,
          orderFilter: (o) => o.id.startsWith('ord-case-d'),
          paymentFilter: (p) => p.orderId.startsWith('ord-case-d'),
        },
      );

      // Todo debe ser estrictamente cero
      expect(sqlManualRow.salesCount).toBe(0);
      expect(sqlManualRow.collectedGross).toBe('0.00');
      expect(sqlManualRow.discounts).toBe('0.00');
      expect(sqlManualRow.refunds).toBe('0.00');

      queryMock.mockResolvedValue([sqlManualRow]);

      const result = await repository.getFinancialSummary({
        startUtc: COMPLEX_FINANCIAL_FIXTURES.windowStartUtc,
        endUtcExclusive: COMPLEX_FINANCIAL_FIXTURES.windowEndUtcExclusive,
      });

      expect(result.salesCount).toBe(0);
      expect(result.collectedGross).toBe('0.00');
      expect(result.netRevenue).toBe('0.00');
      expect(result.isPeriodEmpty).toBe(true);
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('5. Conciliación Consolidada Integral (Todos los Casos A + B + C + D)', () => {
    it('debe coincidir de forma idéntica entre la consulta SQL manual y el servicio de resumen', async () => {
      // 1. Ejecución del Reconciliador SQL Manual
      const sqlManual = ManualSqlReconciler.execute(
        COMPLEX_FINANCIAL_FIXTURES,
        {
          startUtc: COMPLEX_FINANCIAL_FIXTURES.windowStartUtc,
          endUtcExclusive: COMPLEX_FINANCIAL_FIXTURES.windowEndUtcExclusive,
        },
      );

      // Totales esperados en auditoría manual:
      // Gross: 150 (A) + 300 (B) + 250 (C) = 700.00
      expect(sqlManual.collectedGross).toBe('700.00');
      // Sales Count: 1 (A) + 1 (B) + 1 (C) = 3 ventas únicas
      expect(sqlManual.salesCount).toBe(3);
      // Discounts: 20 (orden B) + 10 (ítem B) = 30.00
      expect(sqlManual.discounts).toBe('30.00');
      // Refunds: 50.00 (C)
      expect(sqlManual.refunds).toBe('50.00');
      expect(sqlManual.refundsCount).toBe(1);
      // Delivery: 10.00 (B)
      expect(sqlManual.deliveryCosts).toBe('10.00');

      // 2. Ejecución a través del Repositorio
      queryMock.mockResolvedValue([sqlManual]);

      const serviceSummary = await repository.getFinancialSummary({
        startUtc: COMPLEX_FINANCIAL_FIXTURES.windowStartUtc,
        endUtcExclusive: COMPLEX_FINANCIAL_FIXTURES.windowEndUtcExclusive,
        taxRegime: TaxRegime.TAX_INCLUDED,
        taxRate: '0.13',
      });

      // 3. Auditoría de Invariantes Financieras
      expect(serviceSummary.salesCount).toBe(sqlManual.salesCount);
      expect(serviceSummary.collectedGross).toBe(sqlManual.collectedGross);
      expect(serviceSummary.discounts).toBe(sqlManual.discounts);
      expect(serviceSummary.refunds).toBe(sqlManual.refunds);
      expect(serviceSummary.deliveryCosts).toBe(sqlManual.deliveryCosts);

      // Verificación de Precisión Decimal y Balance al Centavo
      // Net: 700 - 50 (refund) = 650.00
      // Tax: 650 / 1.13 * 0.13 = 74.78
      expect(serviceSummary.tax).toBe('74.78');
      expect(serviceSummary.netRevenue).toBe('650.00');
      expect(serviceSummary.isReconciled).toBe(true);

      // Invariante de reconciliación monetaria:
      const totalEquivalence = new Decimal(serviceSummary.netRevenue).plus(
        new Decimal(serviceSummary.refunds),
      );

      expect(totalEquivalence.toFixed(2)).toBe(serviceSummary.collectedGross);
    });
  });
});
