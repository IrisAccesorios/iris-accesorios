import { OrderStatus } from '../../orders/enums/order-status.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';

export interface OrderFixture {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  discountTotal: string;
  deliveryCost: string;
  totalAmount: string;
}

export interface PaymentFixture {
  id: string;
  orderId: string;
  status: PaymentStatus;
  amount: string;
  currency: string;
  transactionId: string | null;
  approvedAt: Date | null;
  failedAt: Date | null;
  refundedAt: Date | null;
}

export interface OrderItemFixture {
  id: string;
  orderId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  discountSnapshot: number;
  subtotal: number;
}

export interface OrderDeliveryFixture {
  id: string;
  orderId: string;
  branchId: string;
}

export interface FinancialFixturesDataset {
  readonly windowStartUtc: Date;
  readonly windowEndUtcExclusive: Date;
  readonly orders: ReadonlyArray<OrderFixture>;
  readonly payments: ReadonlyArray<PaymentFixture>;
  readonly items: ReadonlyArray<OrderItemFixture>;
  readonly deliveries: ReadonlyArray<OrderDeliveryFixture>;
}

/**
 * Fixtures Financieros Complejos:
 *
 * Caso A: 2 intentos fallidos + 1 captura exitosa
 * - Orden: ord-case-a ($150.00)
 * - Pagos: pay-a-fail-1 (FAILED, $150), pay-a-fail-2 (FAILED, $150), pay-a-success (APPROVED, $150)
 * - Resultado esperado: 1 venta única, $150.00 capturado.
 *
 * Caso B: Pedido con 2 capturas parciales de pago (Split Payment)
 * - Orden: ord-case-b ($300.00, discountTotal: $20.00, deliveryCost: $10.00)
 * - Pagos: pay-b-split-1 ($100.00, APPROVED), pay-b-split-2 ($200.00, APPROVED) con mismo transaction_id
 * - Resultado esperado: 1 venta única, $300.00 capturado, $20.00 descuento, $10.00 flete.
 *
 * Caso C: Venta con reembolso / reverso parcial posterior en la misma ventana
 * - Orden: ord-case-c ($250.00)
 * - Pagos: pay-c-sale ($250.00, APPROVED), pay-c-refund ($50.00, REFUNDED en fecha posterior)
 * - Resultado esperado: 1 venta única, $250.00 capturado, $50.00 devoluciones deducidas.
 *
 * Caso D: Pedidos cancelados comercialmente o con pagos rechazados
 * - Orden: ord-d-cancelled (status: CANCELLED, pago: $180.00 APPROVED) -> Debe ser ignorada 100%.
 * - Orden: ord-d-failed (status: NEW, pago: $90.00 FAILED) -> Debe ser ignorada 100%.
 * - Orden: ord-d-pending (status: NEW, pago: $60.00 PENDING) -> Debe ser ignorada 100%.
 * - Resultado esperado Caso D: 0 ventas, $0.00 capturado.
 */
export const MOCK_WINDOW_START = new Date('2026-10-01T06:00:00.000Z');
export const MOCK_WINDOW_END = new Date('2026-11-01T06:00:00.000Z');
export const DEFAULT_TEST_BRANCH_ID = 'branch-san-salvador-01';

export const COMPLEX_FINANCIAL_FIXTURES: FinancialFixturesDataset = {
  windowStartUtc: MOCK_WINDOW_START,
  windowEndUtcExclusive: MOCK_WINDOW_END,

  orders: [
    // Caso A
    {
      id: 'ord-case-a',
      orderNumber: 'ORD-001A',
      status: OrderStatus.DELIVERED,
      discountTotal: '0.00',
      deliveryCost: '0.00',
      totalAmount: '150.00',
    },
    // Caso B
    {
      id: 'ord-case-b',
      orderNumber: 'ORD-002B',
      status: OrderStatus.READY_FOR_PICKUP,
      discountTotal: '20.00',
      deliveryCost: '10.00',
      totalAmount: '300.00',
    },
    // Caso C
    {
      id: 'ord-case-c',
      orderNumber: 'ORD-003C',
      status: OrderStatus.DELIVERED,
      discountTotal: '0.00',
      deliveryCost: '0.00',
      totalAmount: '250.00',
    },
    // Caso D (Inválidos)
    {
      id: 'ord-case-d-cancelled',
      orderNumber: 'ORD-004D',
      status: OrderStatus.CANCELLED,
      discountTotal: '0.00',
      deliveryCost: '0.00',
      totalAmount: '180.00',
    },
    {
      id: 'ord-case-d-failed',
      orderNumber: 'ORD-005D',
      status: OrderStatus.NEW,
      discountTotal: '0.00',
      deliveryCost: '0.00',
      totalAmount: '90.00',
    },
    {
      id: 'ord-case-d-pending',
      orderNumber: 'ORD-006D',
      status: OrderStatus.NEW,
      discountTotal: '0.00',
      deliveryCost: '0.00',
      totalAmount: '60.00',
    },
  ],

  payments: [
    // Caso A: 2 fallidos seguidos de 1 exitoso
    {
      id: 'pay-a-fail-1',
      orderId: 'ord-case-a',
      status: PaymentStatus.FAILED,
      amount: '150.00',
      currency: 'USD',
      transactionId: 'tx-a-attempt-1',
      approvedAt: null,
      failedAt: new Date('2026-10-02T10:00:00.000Z'),
      refundedAt: null,
    },
    {
      id: 'pay-a-fail-2',
      orderId: 'ord-case-a',
      status: PaymentStatus.FAILED,
      amount: '150.00',
      currency: 'USD',
      transactionId: 'tx-a-attempt-2',
      approvedAt: null,
      failedAt: new Date('2026-10-02T10:05:00.000Z'),
      refundedAt: null,
    },
    {
      id: 'pay-a-success',
      orderId: 'ord-case-a',
      status: PaymentStatus.APPROVED,
      amount: '150.00',
      currency: 'USD',
      transactionId: 'tx-a-captured',
      approvedAt: new Date('2026-10-02T10:15:00.000Z'),
      failedAt: null,
      refundedAt: null,
    },

    // Caso B: 2 capturas parciales para 1 sola orden (Split Payment)
    {
      id: 'pay-b-split-1',
      orderId: 'ord-case-b',
      status: PaymentStatus.APPROVED,
      amount: '100.00',
      currency: 'USD',
      transactionId: 'tx-b-shared-gateway',
      approvedAt: new Date('2026-10-05T14:00:00.000Z'),
      failedAt: null,
      refundedAt: null,
    },
    {
      id: 'pay-b-split-2',
      orderId: 'ord-case-b',
      status: PaymentStatus.APPROVED,
      amount: '200.00',
      currency: 'USD',
      transactionId: 'tx-b-shared-gateway',
      approvedAt: new Date('2026-10-05T14:30:00.000Z'),
      failedAt: null,
      refundedAt: null,
    },

    // Caso C: Venta de $250 con reverso posterior de $50
    {
      id: 'pay-c-sale',
      orderId: 'ord-case-c',
      status: PaymentStatus.APPROVED,
      amount: '250.00',
      currency: 'USD',
      transactionId: 'tx-c-settlement',
      approvedAt: new Date('2026-10-10T12:00:00.000Z'),
      failedAt: null,
      refundedAt: null,
    },
    {
      id: 'pay-c-refund',
      orderId: 'ord-case-c',
      status: PaymentStatus.REFUNDED,
      amount: '50.00',
      currency: 'USD',
      transactionId: 'tx-c-settlement-ref',
      approvedAt: null,
      failedAt: null,
      refundedAt: new Date('2026-10-12T16:00:00.000Z'),
    },

    // Caso D: Pagos excluidos (de órdenes canceladas, fallidas o pendientes)
    {
      id: 'pay-d-cancelled-order',
      orderId: 'ord-case-d-cancelled',
      status: PaymentStatus.APPROVED,
      amount: '180.00',
      currency: 'USD',
      transactionId: 'tx-d-cancelled',
      approvedAt: new Date('2026-10-15T09:00:00.000Z'),
      failedAt: null,
      refundedAt: null,
    },
    {
      id: 'pay-d-failed-order',
      orderId: 'ord-case-d-failed',
      status: PaymentStatus.FAILED,
      amount: '90.00',
      currency: 'USD',
      transactionId: 'tx-d-failed',
      approvedAt: null,
      failedAt: new Date('2026-10-16T11:00:00.000Z'),
      refundedAt: null,
    },
    {
      id: 'pay-d-pending-order',
      orderId: 'ord-case-d-pending',
      status: PaymentStatus.PENDING,
      amount: '60.00',
      currency: 'USD',
      transactionId: 'tx-d-pending',
      approvedAt: null,
      failedAt: null,
      refundedAt: null,
    },
  ],

  items: [
    {
      id: 'item-a-1',
      orderId: 'ord-case-a',
      productId: 'prod-001',
      quantity: 1,
      unitPrice: 150.0,
      discountSnapshot: 0.0,
      subtotal: 150.0,
    },
    {
      id: 'item-b-1',
      orderId: 'ord-case-b',
      productId: 'prod-002',
      quantity: 2,
      unitPrice: 160.0,
      discountSnapshot: 10.0, // Descuento a nivel de renglón
      subtotal: 310.0,
    },
    {
      id: 'item-c-1',
      orderId: 'ord-case-c',
      productId: 'prod-003',
      quantity: 1,
      unitPrice: 250.0,
      discountSnapshot: 0.0,
      subtotal: 250.0,
    },
  ],

  deliveries: [
    {
      id: 'del-a',
      orderId: 'ord-case-a',
      branchId: DEFAULT_TEST_BRANCH_ID,
    },
    {
      id: 'del-b',
      orderId: 'ord-case-b',
      branchId: DEFAULT_TEST_BRANCH_ID,
    },
    {
      id: 'del-c',
      orderId: 'ord-case-c',
      branchId: DEFAULT_TEST_BRANCH_ID,
    },
    {
      id: 'del-d-cancelled',
      orderId: 'ord-case-d-cancelled',
      branchId: DEFAULT_TEST_BRANCH_ID,
    },
  ],
};
