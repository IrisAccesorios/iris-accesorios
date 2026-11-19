import {
  IdempotencyTracker,
  generateIdempotencyKey,
  isOrderEligible,
  isPaymentEligible,
  mapBatchToSalesFacts,
  mapOrderToSalesFact,
  RawOrderInput,
  RawPaymentInput,
} from './sales-fact.mapper';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import {
  SalesChannelType,
  SalesLineKind,
  SalesSourceType,
} from '../interfaces/sales-fact.interface';

describe('SalesFactMapper - Reglas de Elegibilidad, Idempotencia y Pagos Parciales', () => {
  const baseMockOrder: RawOrderInput = {
    id: 'ord-uuid-001',
    orderNumber: 'A7K29P4Q',
    subtotal: '100.00',
    discountTotal: '10.00',
    deliveryCost: '5.00',
    totalAmount: '95.00',
    status: OrderStatus.DELIVERED,
    customerId: 'cust-uuid-100',
    createdAt: new Date('2026-10-12T10:00:00.000Z'),
    delivery: {
      branchId: 'branch-uuid-san-salvador',
      deliveryType: 'PICKUP',
    },
    items: [
      {
        id: 'line-item-1',
        productId: 'prod-uuid-10',
        quantity: 1,
        unitPrice: 50.0,
        subtotal: 50.0,
        sku: 'P-10-M',
      },
      {
        id: 'line-item-2',
        productId: 'prod-uuid-20',
        quantity: 2,
        unitPrice: 20.0,
        subtotal: 40.0,
        sku: 'P-20-L',
      },
    ],
  };

  const baseApprovedPayment: RawPaymentInput = {
    id: 'pay-uuid-001',
    orderId: 'ord-uuid-001',
    status: PaymentStatus.APPROVED,
    amount: '95.00',
    currency: 'USD',
    transactionId: 'gw-tx-unique-999',
    approvedAt: new Date('2026-10-12T10:05:00.000Z'),
  };

  // =========================================================================
  // 1. REGLAS DE ELEGIBILIDAD TRANSACCIONAL
  // =========================================================================
  describe('1. Reglas de Elegibilidad Transaccional', () => {
    it('debe aceptar pagos con estado APPROVED, COMPLETED y CAPTURED', () => {
      expect(
        isPaymentEligible({
          ...baseApprovedPayment,
          status: PaymentStatus.APPROVED,
        }),
      ).toBe(true);
      expect(
        isPaymentEligible({ ...baseApprovedPayment, status: 'COMPLETED' }),
      ).toBe(true);
      expect(
        isPaymentEligible({ ...baseApprovedPayment, status: 'CAPTURED' }),
      ).toBe(true);
    });

    it('debe excluir explícitamente intenciones de pago PENDING, PENDING_PAYMENT, INITIATED, FAILED y CANCELLED', () => {
      expect(
        isPaymentEligible({
          ...baseApprovedPayment,
          status: PaymentStatus.PENDING,
        }),
      ).toBe(false);
      expect(
        isPaymentEligible({
          ...baseApprovedPayment,
          status: 'PENDING_PAYMENT',
        }),
      ).toBe(false);
      expect(
        isPaymentEligible({ ...baseApprovedPayment, status: 'INITIATED' }),
      ).toBe(false);
      expect(
        isPaymentEligible({
          ...baseApprovedPayment,
          status: PaymentStatus.FAILED,
        }),
      ).toBe(false);
      expect(
        isPaymentEligible({
          ...baseApprovedPayment,
          status: PaymentStatus.CANCELLED,
        }),
      ).toBe(false);
    });

    it('debe rechazar órdenes con status CANCELLED devolviendo null', () => {
      const cancelledOrder: RawOrderInput = {
        ...baseMockOrder,
        status: OrderStatus.CANCELLED,
      };

      expect(isOrderEligible(cancelledOrder)).toBe(false);

      const fact = mapOrderToSalesFact(cancelledOrder, baseApprovedPayment);
      expect(fact).toBeNull();
    });

    it('debe rechazar pedidos sin ningún pago capturado/aprobado devolviendo null', () => {
      const pendingPayment: RawPaymentInput = {
        ...baseApprovedPayment,
        status: PaymentStatus.PENDING,
      };

      const fact = mapOrderToSalesFact(baseMockOrder, pendingPayment);
      expect(fact).toBeNull();
    });

    it('debe rechazar pagos con monto menor o igual a cero', () => {
      const zeroPayment: RawPaymentInput = {
        ...baseApprovedPayment,
        amount: '0.00',
      };

      expect(isPaymentEligible(zeroPayment)).toBe(false);
      expect(mapOrderToSalesFact(baseMockOrder, zeroPayment)).toBeNull();
    });
  });

  // =========================================================================
  // 2. IDEMPOTENCIA Y PREVENCIÓN DE DUPLICIDAD ANTE REINTENTOS DE WEBHOOKS
  // =========================================================================
  describe('2. Idempotencia y Prevención de Duplicidad', () => {
    it('debe generar una clave de idempotencia consistente basada en transactionId', () => {
      const key = generateIdempotencyKey(baseApprovedPayment, baseMockOrder.id);
      expect(key).toBe('tx:gw-tx-unique-999');
    });

    it('debe evitar que reintentos de webhooks dupliquen el monto o las ventas en el tracker', () => {
      const tracker = new IdempotencyTracker();

      // Primer webhook exitoso
      const fact1 = mapOrderToSalesFact(baseMockOrder, baseApprovedPayment, {
        idempotencyTracker: tracker,
      });
      expect(fact1).not.toBeNull();
      expect(fact1?.totalAmount).toBe(95.0);

      // Segundo webhook duplicado con la misma transacción
      const fact2 = mapOrderToSalesFact(baseMockOrder, baseApprovedPayment, {
        idempotencyTracker: tracker,
      });
      // La segunda llamada es ignorada por idempotencia
      expect(fact2).toBeNull();
    });

    it('debe procesar lotes con órdenes duplicadas registrándolas exactamente una vez', () => {
      const tracker = new IdempotencyTracker();

      const batch: RawOrderInput[] = [
        { ...baseMockOrder, payment: baseApprovedPayment },
        { ...baseMockOrder, payment: baseApprovedPayment }, // Duplicado en batch
      ];

      const facts = mapBatchToSalesFacts(batch, {
        idempotencyTracker: tracker,
      });
      expect(facts).toHaveLength(1);
    });
  });

  // =========================================================================
  // 3. MODELADO DE PAGOS PARCIALES (SPLIT PAYMENTS)
  // =========================================================================
  describe('3. Modelado de Pagos Parciales (Split Payments)', () => {
    it('debe consolidar múltiples abonos de una orden sin duplicar las líneas físicas de productos', () => {
      // Orden de $100.00 cubierta con 2 abonos de $50.00
      const partialPayment1: RawPaymentInput = {
        id: 'pay-abono-1',
        orderId: baseMockOrder.id,
        status: PaymentStatus.APPROVED,
        amount: '50.00',
        transactionId: 'gw-tx-partial-1',
        approvedAt: new Date('2026-10-12T10:00:00.000Z'),
      };

      const partialPayment2: RawPaymentInput = {
        id: 'pay-abono-2',
        orderId: baseMockOrder.id,
        status: PaymentStatus.APPROVED,
        amount: '50.00',
        transactionId: 'gw-tx-partial-2',
        approvedAt: new Date('2026-10-12T10:15:00.000Z'), // Captura posterior
      };

      const fact = mapOrderToSalesFact(baseMockOrder, [
        partialPayment1,
        partialPayment2,
      ]);

      expect(fact).not.toBeNull();
      // 1. El monto total cobrado es la sumatoria de ambos abonos ($100.00)
      expect(fact?.totalAmount).toBe(100.0);

      // 2. Las líneas físicas de productos NO se multiplicaron por los 2 abonos (exactamente 2 líneas, no 4)
      expect(fact?.lines).toHaveLength(2);
      expect(fact?.lines[0].quantity).toBe(1);
      expect(fact?.lines[1].quantity).toBe(2);

      // 3. Metadatos reflejan el split payment
      expect(fact?.metadata?.isSplitPayment).toBe(true);
      expect(fact?.metadata?.partialPaymentsCount).toBe(2);
      expect(fact?.metadata?.partialPaymentIds).toEqual([
        'pay-abono-1',
        'pay-abono-2',
      ]);

      // 4. paidAt toma el instante del último abono de confirmación
      expect(fact?.paidAt.toISOString()).toBe('2026-10-12T10:15:00.000Z');
    });

    it('debe ignorar abonos fallidos dentro de una orden con pagos parciales mixtos', () => {
      const approvedPayment: RawPaymentInput = {
        id: 'pay-valid',
        status: PaymentStatus.APPROVED,
        amount: '60.00',
        transactionId: 'tx-valid',
        approvedAt: new Date('2026-10-12T10:00:00.000Z'),
      };

      const failedPayment: RawPaymentInput = {
        id: 'pay-failed',
        status: PaymentStatus.FAILED,
        amount: '40.00',
        transactionId: 'tx-failed',
      };

      const fact = mapOrderToSalesFact(baseMockOrder, [
        approvedPayment,
        failedPayment,
      ]);

      expect(fact).not.toBeNull();
      // Solo computa el abono aprobado ($60.00), excluyendo el fallido
      expect(fact?.totalAmount).toBe(60.0);
      expect(fact?.metadata?.partialPaymentsCount).toBe(1);
    });
  });

  // =========================================================================
  // 4. CÁLCULO TRIBUTARIO Y CANALES DE VENTA
  // =========================================================================
  describe('4. Cálculo Tributario (IVA 13%) y Canal de Venta', () => {
    it('debe desglosar el ingreso neto operativo y el débito fiscal IVA con precisión decimal', () => {
      const fact = mapOrderToSalesFact(baseMockOrder, baseApprovedPayment, {
        taxRate: 0.13,
      });

      expect(fact).not.toBeNull();
      // totalAmount: 95.00, deliveryCost: 5.00 -> base imponible mercancía: 90.00
      // netRevenue = 90.00 / 1.13 = 79.65
      // taxAmount = 90.00 - 79.65 = 10.35
      expect(fact?.netRevenueAmount).toBe(79.65);
      expect(fact?.taxAmount).toBe(10.35);
      expect(fact?.totalAmount).toBe(95.0);
    });

    it('debe asignar canal PHYSICAL para ventas originadas en POS', () => {
      const fact = mapOrderToSalesFact(baseMockOrder, baseApprovedPayment, {
        sourceType: SalesSourceType.POS,
      });

      expect(fact?.sourceType).toBe(SalesSourceType.POS);
      expect(fact?.channel).toBe(SalesChannelType.PHYSICAL);
    });
  });
});
