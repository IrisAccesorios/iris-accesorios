import { OrderStatus } from '../../src/module/orders/enums/order-status.enum';
import { PaymentStatus } from '../../src/module/payments/enums/payment-status.enum';
import { PaymentMethod } from '../../src/module/payments/enums/payment-method.enum';
import { DeliveryMethod } from '../../src/module/orders/enums/delivery-method.enum';
import { SalesChannelType } from '../../src/module/dashboard/interfaces/sales-fact.interface';

/**
 * Fixtures Complejos para Pruebas E2E, Integración y TDD del Dashboard.
 *
 * Incluye los 5 escenarios canónicos de datos financieros:
 * 1. Transacciones con split capture (2 capturas parciales aprobadas) y reversos posteriores.
 * 2. Ventas multicanal (PHYSICAL / POS, ONLINE / Web, UNKNOWN / Legacy).
 * 3. Mezcla de ítems PRODUCT (mercancía física de almacén) y SERVICE (conceptos intangibles).
 * 4. Usuarios registrados (recurrentes y nuevos) vs. compras anónimas de invitados (guest).
 * 5. Líneas con snapshot de costo histórico faltante (NIIF 15) y productos dados de baja lógica (soft-delete).
 */

export interface E2EBranchFixture {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly isActive: boolean;
}

export interface E2ECustomerFixture {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
  readonly totalOrders: number;
  readonly isAnonymous: boolean;
}

export interface E2EProductInventoryFixture {
  readonly productId: string;
  readonly inventoryId: string;
  readonly detailId: string;
  readonly name: string;
  readonly sku: string;
  readonly onHandStock: number;
  readonly reservedStock: number;
  readonly unitCost: number;
  readonly minStock: number;
  readonly isService: boolean;
  readonly isDeleted: boolean;
  readonly branchId?: string;
}

export interface E2EOrderItemFixture {
  readonly id: string;
  readonly orderId: string;
  readonly productId: string;
  readonly sku: string;
  readonly quantity: number;
  readonly unitPrice: number;
  readonly subtotal: number;
  readonly discountSnapshot?: number;
  readonly unitCostSnapshot?: number | null;
  readonly kind: string;
}

export interface E2EPaymentFixture {
  readonly id: string;
  readonly orderId: string;
  readonly status: PaymentStatus;
  readonly amount: string;
  readonly currency: string;
  readonly transactionId: string;
  readonly paymentMethod: PaymentMethod;
  readonly externalReference?: string;
  readonly approvedAt?: Date | null;
  readonly refundedAt?: Date | null;
}

export interface E2EOrderFixture {
  readonly id: string;
  readonly orderNumber: string;
  readonly status: OrderStatus;
  readonly customerId?: string | null;
  readonly guestCustomerId?: string | null;
  readonly branchId?: string | null;
  readonly subtotal: string;
  readonly discountTotal: string;
  readonly deliveryCost: string;
  readonly totalAmount: string;
  readonly channel?: SalesChannelType;
  readonly deliveryMethod: DeliveryMethod;
  readonly guestAccessTokenHash?: string | null;
  readonly contactSnapshot?: Record<string, any>;
  readonly createdAt: Date;
  readonly items: ReadonlyArray<E2EOrderItemFixture>;
  readonly payments: ReadonlyArray<E2EPaymentFixture>;
}

// ── 1. SUCURSALES (Multi-tenant & Branch Scope) ─────────────────────────────
export const BRANCH_CENTRAL: E2EBranchFixture = Object.freeze({
  id: '11111111-1111-4111-8111-111111111111',
  code: 'SUC-01',
  name: 'Sucursal Central San Salvador',
  isActive: true,
});

export const BRANCH_ORIENTE: E2EBranchFixture = Object.freeze({
  id: '22222222-2222-4222-8222-222222222222',
  code: 'SUC-02',
  name: 'Sucursal Oriente San Miguel',
  isActive: true,
});

// ── 2. CLIENTES (Cohorte US-52 y Aislamiento de Invitados) ───────────────────
export const CUSTOMER_RECURRENT: E2ECustomerFixture = Object.freeze({
  id: 'aaaaaaaa-1111-4111-8111-111111111111',
  email: 'cliente.frecuente@empresa.com',
  fullName: 'Carlos Recurrente',
  totalOrders: 4, // >= 2: Clasificado como Repeat Customer
  isAnonymous: false,
});

export const CUSTOMER_ONE_TIME: E2ECustomerFixture = Object.freeze({
  id: 'bbbbbbbb-2222-4111-8111-222222222222',
  email: 'cliente.nuevo@empresa.com',
  fullName: 'Ana Primera Vez',
  totalOrders: 1, // == 1: Clasificado como Unique Purchase Customer
  isAnonymous: false,
});

// ── 3. CATÁLOGO E INVENTARIO (US-53, Semáforo y Soft-Delete) ─────────────────
export const PRODUCT_HEALTHY: E2EProductInventoryFixture = Object.freeze({
  productId: 'prod-0001-4111-8111-111111111111',
  inventoryId: 'inv-0001-4111-8111-111111111111',
  detailId: 'det-0001-4111-8111-111111111111',
  name: 'Taladro Percutor Industrial 850W',
  sku: 'SKU-TALADRO-850',
  onHandStock: 45, // > 30: Semáforo VERDE (Healthy)
  reservedStock: 5,
  unitCost: 60.0,
  minStock: 10,
  isService: false,
  isDeleted: false,
  branchId: BRANCH_CENTRAL.id,
});

export const PRODUCT_WARNING: E2EProductInventoryFixture = Object.freeze({
  productId: 'prod-0002-4111-8111-222222222222',
  inventoryId: 'inv-0002-4111-8111-222222222222',
  detailId: 'det-0002-4111-8111-222222222222',
  name: 'Amoladora Angular 4-1/2"',
  sku: 'SKU-AMOLADORA-45',
  onHandStock: 25, // 11 a 30: Semáforo AMARILLO (Warning)
  reservedStock: 2,
  unitCost: 35.0,
  minStock: 10,
  isService: false,
  isDeleted: false,
  branchId: BRANCH_CENTRAL.id,
});

export const PRODUCT_CRITICAL: E2EProductInventoryFixture = Object.freeze({
  productId: 'prod-0003-4111-8111-333333333333',
  inventoryId: 'inv-0003-4111-8111-333333333333',
  detailId: 'det-0003-4111-8111-333333333333',
  name: 'Soldadora Inverter 200A',
  sku: 'SKU-SOLDADORA-200',
  onHandStock: 8, // <= 10: Semáforo ROJO (Critical)
  reservedStock: 0,
  unitCost: 180.0,
  minStock: 10,
  isService: false,
  isDeleted: false,
  branchId: BRANCH_CENTRAL.id,
});

export const PRODUCT_SOFT_DELETED: E2EProductInventoryFixture = Object.freeze({
  productId: 'prod-0004-4111-8111-444444444444',
  inventoryId: 'inv-0004-4111-8111-444444444444',
  detailId: 'det-0004-4111-8111-444444444444',
  name: 'Compresor de Aire 50L Descatalogado',
  sku: 'SKU-COMPRESOR-50L',
  onHandStock: 0,
  reservedStock: 0,
  unitCost: 220.0,
  minStock: 5,
  isService: false,
  isDeleted: true, // SOFT-DELETED: Excluido de inventario activo pero retenido en ranking histórico
  branchId: BRANCH_CENTRAL.id,
});

export const SERVICE_INTANGIBLE: E2EProductInventoryFixture = Object.freeze({
  productId: 'serv-0005-4111-8111-555555555555',
  inventoryId: 'inv-0005-4111-8111-555555555555',
  detailId: 'det-0005-4111-8111-555555555555',
  name: 'Servicio de Armado e Instalación en Obra',
  sku: 'SERV-INSTALACION-OBRA',
  onHandStock: 0,
  reservedStock: 0,
  unitCost: 0.0,
  minStock: 0,
  isService: true, // INTANGIBLE: Ingreso computado sin impactar stock ni inventario
  isDeleted: false,
});

// ── 4. DATASET FINANCIERO COMPLEJO ──────────────────────────────────────────

export const E2E_WINDOW_START_UTC = new Date('2026-10-01T06:00:00.000Z');
export const E2E_WINDOW_END_UTC = new Date('2026-10-15T06:00:00.000Z');

/**
 * CASO 1: Transacción con Split Payment (2 capturas parciales aprobadas).
 * - Total orden: $300.00 (capturas: $100.00 + $200.00 con mismo transaction_id).
 * - Verificación: Exactamente 1 venta única comprobada en salesCount (anti fan-out).
 */
export const ORDER_SPLIT_PAYMENT: E2EOrderFixture = Object.freeze({
  id: 'ord-split-0001-4111-8111-111111111111',
  orderNumber: 'ORD-SPL1',
  status: OrderStatus.DELIVERED,
  customerId: CUSTOMER_RECURRENT.id,
  branchId: BRANCH_CENTRAL.id,
  subtotal: '290.00',
  discountTotal: '20.00',
  deliveryCost: '30.00',
  totalAmount: '300.00',
  channel: SalesChannelType.ONLINE,
  deliveryMethod: DeliveryMethod.HOME_DELIVERY,
  guestAccessTokenHash: null,
  createdAt: new Date('2026-10-02T10:00:00.000Z'),
  items: [
    {
      id: 'item-split-1',
      orderId: 'ord-split-0001-4111-8111-111111111111',
      productId: PRODUCT_HEALTHY.productId,
      sku: PRODUCT_HEALTHY.sku,
      quantity: 2,
      unitPrice: 145.0,
      subtotal: 290.0,
      discountSnapshot: 20.0,
      unitCostSnapshot: 60.0, // Snapshot histórico inmutable presente
      kind: 'PRODUCT',
    },
  ],
  payments: [
    {
      id: 'pay-split-1',
      orderId: 'ord-split-0001-4111-8111-111111111111',
      status: PaymentStatus.APPROVED,
      amount: '100.00',
      currency: 'USD',
      transactionId: 'TXN-SPLIT-999',
      paymentMethod: PaymentMethod.CARD,
      approvedAt: new Date('2026-10-02T10:05:00.000Z'),
    },
    {
      id: 'pay-split-2',
      orderId: 'ord-split-0001-4111-8111-111111111111',
      status: PaymentStatus.APPROVED,
      amount: '200.00',
      currency: 'USD',
      transactionId: 'TXN-SPLIT-999',
      paymentMethod: PaymentMethod.CARD,
      approvedAt: new Date('2026-10-02T10:06:00.000Z'),
    },
  ],
});

/**
 * CASO 2: Venta aprobada con reembolso parcial posterior devengado en la misma ventana.
 * - Captura: $250.00 (APPROVED). Reembolso: $50.00 (REFUNDED).
 * - Verificación: Contra-revenue deducido, netRevenue = $200.00 al centavo.
 */
export const ORDER_WITH_REFUND: E2EOrderFixture = Object.freeze({
  id: 'ord-refund-0002-4111-8111-222222222222',
  orderNumber: 'ORD-REF2',
  status: OrderStatus.DELIVERED,
  customerId: CUSTOMER_ONE_TIME.id,
  branchId: BRANCH_CENTRAL.id,
  subtotal: '250.00',
  discountTotal: '0.00',
  deliveryCost: '0.00',
  totalAmount: '250.00',
  channel: SalesChannelType.ONLINE,
  deliveryMethod: DeliveryMethod.HOME_DELIVERY,
  guestAccessTokenHash: null,
  createdAt: new Date('2026-10-04T12:00:00.000Z'),
  items: [
    {
      id: 'item-refund-1',
      orderId: 'ord-refund-0002-4111-8111-222222222222',
      productId: PRODUCT_WARNING.productId,
      sku: PRODUCT_WARNING.sku,
      quantity: 5,
      unitPrice: 50.0,
      subtotal: 250.0,
      discountSnapshot: 0.0,
      unitCostSnapshot: 35.0,
      kind: 'PRODUCT',
    },
  ],
  payments: [
    {
      id: 'pay-ref-sale',
      orderId: 'ord-refund-0002-4111-8111-222222222222',
      status: PaymentStatus.APPROVED,
      amount: '250.00',
      currency: 'USD',
      transactionId: 'TXN-REF-SALE',
      paymentMethod: PaymentMethod.CARD,
      approvedAt: new Date('2026-10-04T12:05:00.000Z'),
    },
    {
      id: 'pay-ref-reversal',
      orderId: 'ord-refund-0002-4111-8111-222222222222',
      status: PaymentStatus.REFUNDED,
      amount: '50.00',
      currency: 'USD',
      transactionId: 'TXN-REF-REVERSAL',
      paymentMethod: PaymentMethod.CARD,
      refundedAt: new Date('2026-10-08T15:00:00.000Z'),
    },
  ],
});

/**
 * CASO 3: Venta física POS con mezcla de PRODUCT (mercancía) y SERVICE (intangible).
 * - Renglones: 1 Soldadora ($180) + 1 Servicio de Armado ($50) = $230.00.
 * - Verificación: Canal PHYSICAL comprobado por terminal POS, el servicio suma a revenue pero no afecta inventario.
 */
export const ORDER_POS_MIXED_SERVICE: E2EOrderFixture = Object.freeze({
  id: 'ord-pos-0003-4111-8111-333333333333',
  orderNumber: 'ORD-POS3',
  status: OrderStatus.DELIVERED,
  customerId: null, // Venta mostrador sin registro de cliente
  guestCustomerId: null,
  branchId: BRANCH_CENTRAL.id,
  subtotal: '230.00',
  discountTotal: '0.00',
  deliveryCost: '0.00',
  totalAmount: '230.00',
  channel: SalesChannelType.PHYSICAL,
  deliveryMethod: DeliveryMethod.PICKUP,
  contactSnapshot: {
    terminalId: 'POS-TERM-CASH-01',
    isPosTerminal: true,
  },
  createdAt: new Date('2026-10-06T14:30:00.000Z'),
  items: [
    {
      id: 'item-pos-prod',
      orderId: 'ord-pos-0003-4111-8111-333333333333',
      productId: PRODUCT_CRITICAL.productId,
      sku: PRODUCT_CRITICAL.sku,
      quantity: 1,
      unitPrice: 180.0,
      subtotal: 180.0,
      discountSnapshot: 0.0,
      unitCostSnapshot: 120.0,
      kind: 'PRODUCT',
    },
    {
      id: 'item-pos-serv',
      orderId: 'ord-pos-0003-4111-8111-333333333333',
      productId: SERVICE_INTANGIBLE.productId,
      sku: SERVICE_INTANGIBLE.sku,
      quantity: 1,
      unitPrice: 50.0,
      subtotal: 50.0,
      discountSnapshot: 0.0,
      unitCostSnapshot: 0.0, // Servicio con política aprobada
      kind: 'SERVICE',
    },
  ],
  payments: [
    {
      id: 'pay-pos-1',
      orderId: 'ord-pos-0003-4111-8111-333333333333',
      status: PaymentStatus.APPROVED,
      amount: '230.00',
      currency: 'USD',
      transactionId: 'TXN-POS-003',
      paymentMethod: PaymentMethod.PAY_AT_STORE,
      externalReference: 'POS-CASH-REC-001',
      approvedAt: new Date('2026-10-06T14:35:00.000Z'),
    },
  ],
});

/**
 * CASO 4: Venta de usuario invitado (guest) sin registro previo.
 * - Verificación: Se segrega en anonymousSales sin alterar la cohorte de clientes registrados.
 */
export const ORDER_GUEST_ECOMMERCE: E2EOrderFixture = Object.freeze({
  id: 'ord-guest-0004-4111-8111-444444444444',
  orderNumber: 'ORD-GST4',
  status: OrderStatus.DELIVERED,
  customerId: null,
  guestCustomerId: 'gst-0001-4111-8111-111111111111',
  branchId: BRANCH_CENTRAL.id,
  subtotal: '120.00',
  discountTotal: '0.00',
  deliveryCost: '15.00',
  totalAmount: '135.00',
  channel: SalesChannelType.ONLINE,
  deliveryMethod: DeliveryMethod.HOME_DELIVERY,
  guestAccessTokenHash: 'sha256_hash_de_acceso_invitado_valido',
  createdAt: new Date('2026-10-07T16:00:00.000Z'),
  items: [
    {
      id: 'item-guest-1',
      orderId: 'ord-guest-0004-4111-8111-444444444444',
      productId: PRODUCT_HEALTHY.productId,
      sku: PRODUCT_HEALTHY.sku,
      quantity: 1,
      unitPrice: 120.0,
      subtotal: 120.0,
      discountSnapshot: 0.0,
      unitCostSnapshot: 60.0,
      kind: 'PRODUCT',
    },
  ],
  payments: [
    {
      id: 'pay-guest-1',
      orderId: 'ord-guest-0004-4111-8111-444444444444',
      status: PaymentStatus.APPROVED,
      amount: '135.00',
      currency: 'USD',
      transactionId: 'TXN-GST-ONLINE',
      paymentMethod: PaymentMethod.CARD,
      approvedAt: new Date('2026-10-07T16:05:00.000Z'),
    },
  ],
});

/**
 * CASO 5: Venta con costo histórico faltante (unit_cost_snapshot = null) y producto soft-deleted.
 * - Verificación: Activa HISTORICAL_COST_UNAVAILABLE en grossMargin, coverageRatio < 100%.
 */
export const ORDER_MISSING_COST_SOFT_DELETED: E2EOrderFixture = Object.freeze({
  id: 'ord-nocost-0005-4111-8111-555555555555',
  orderNumber: 'ORD-NOC5',
  status: OrderStatus.DELIVERED,
  customerId: CUSTOMER_RECURRENT.id,
  branchId: BRANCH_CENTRAL.id,
  subtotal: '220.00',
  discountTotal: '0.00',
  deliveryCost: '0.00',
  totalAmount: '220.00',
  channel: SalesChannelType.UNKNOWN, // Venta legacy sin evidencia documental
  deliveryMethod: DeliveryMethod.PICKUP,
  createdAt: new Date('2026-10-09T11:00:00.000Z'),
  items: [
    {
      id: 'item-nocost-1',
      orderId: 'ord-nocost-0005-4111-8111-555555555555',
      productId: PRODUCT_SOFT_DELETED.productId,
      sku: PRODUCT_SOFT_DELETED.sku,
      quantity: 1,
      unitPrice: 220.0,
      subtotal: 220.0,
      discountSnapshot: 0.0,
      unitCostSnapshot: null, // COSTO FALTANTE: Dispara congelamiento de margen bruto
      kind: 'PRODUCT',
    },
  ],
  payments: [
    {
      id: 'pay-nocost-1',
      orderId: 'ord-nocost-0005-4111-8111-555555555555',
      status: PaymentStatus.APPROVED,
      amount: '220.00',
      currency: 'USD',
      transactionId: 'TXN-LEGACY-005',
      paymentMethod: PaymentMethod.CARD,
      approvedAt: new Date('2026-10-09T11:05:00.000Z'),
    },
  ],
});

export const ALL_E2E_ORDERS: ReadonlyArray<E2EOrderFixture> = Object.freeze([
  ORDER_SPLIT_PAYMENT,
  ORDER_WITH_REFUND,
  ORDER_POS_MIXED_SERVICE,
  ORDER_GUEST_ECOMMERCE,
  ORDER_MISSING_COST_SOFT_DELETED,
]);
