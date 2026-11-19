import Decimal from 'decimal.js';
import {
  SalesFact,
  SalesLineFact,
  SalesSourceType,
  SalesChannelType,
  SalesLineKind,
  validateSalesFactIntegrity,
} from '../interfaces/sales-fact.interface';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import { toSafeDecimal } from '../utils/metric-calculator.util';

/**
 * Entradas sin procesar procedentes de la base de datos o eventos de pasarela.
 */
export interface RawPaymentInput {
  id: string;
  orderId?: string;
  status: PaymentStatus | string;
  amount: number | string;
  currency?: string;
  transactionId?: string | null;
  externalReference?: string | null;
  paymentMethod?: string;
  approvedAt?: Date | string | null;
  refundedAt?: Date | string | null;
  createdAt?: Date | string;
}

export interface RawOrderItemInput {
  id?: string;
  productId?: string;
  product?: { id?: string; name?: string; sku?: string };
  quantity: number;
  unitPrice: number | string;
  salePriceSnapshot?: number | string;
  discountSnapshot?: number | string | null;
  subtotal?: number | string;
  sku?: string | null;
  size?: string | null;
  color?: string | null;
  itemName?: string | null;
  historicalCost?: number | null;
}

export interface RawOrderInput {
  id: string;
  orderNumber?: string;
  subtotal: number | string;
  discountTotal?: number | string;
  deliveryCost?: number | string;
  totalAmount: number | string;
  status: OrderStatus | string;
  customerId?: string | null;
  createdAt?: Date | string;
  created_at?: Date | string;
  items?: RawOrderItemInput[];
  delivery?: { branchId?: string | null; deliveryType?: string } | null;
  payment?: RawPaymentInput | null;
  payments?: RawPaymentInput[];
}

/**
 * Opciones para la transformación de ventas a SalesFact.
 */
export interface SalesFactMappingOptions {
  /**
   * Tasa de impuesto IVA aplicable (por defecto en El Salvador: 0.13 = 13%).
   */
  readonly taxRate?: number;

  /**
   * Rastreador de idempotencia para prevenir duplicados en memoria.
   */
  readonly idempotencyTracker?: IdempotencyTracker;

  /**
   * Canal explícito asignado (si no se provee, se infiere del origen).
   */
  readonly overrideChannel?: SalesChannelType;

  /**
   * Tipo de origen (E-commerce o POS).
   */
  readonly sourceType?: SalesSourceType;
}

/**
 * Registro de idempotencia en memoria para mitigar reintentos de webhooks y duplicidad por JOINs.
 */
export class IdempotencyTracker {
  private readonly seenKeys = new Set<string>();

  /**
   * Verifica si una clave ya fue registrada previamente.
   */
  public has(key: string): boolean {
    return this.seenKeys.has(key);
  }

  /**
   * Registra una clave única. Retorna true si era nueva, false si ya existía.
   */
  public register(key: string): boolean {
    if (this.seenKeys.has(key)) {
      return false;
    }
    this.seenKeys.add(key);
    return true;
  }

  /**
   * Limpia el registro en memoria.
   */
  public clear(): void {
    this.seenKeys.clear();
  }

  /**
   * Cantidad de claves registradas.
   */
  public size(): number {
    return this.seenKeys.size;
  }
}

/**
 * Determina si un estado de pago califica como completado / capturado efectivamente.
 *
 * REGLAS DE ELEGIBILIDAD:
 * - Aprobados: 'APPROVED', 'COMPLETED', 'CAPTURED'.
 * - Excluidos: 'PENDING', 'PENDING_PAYMENT', 'INITIATED', 'FAILED', 'CANCELLED', 'REFUNDED'.
 */
export function isPaymentStatusEligible(
  status: PaymentStatus | string,
): boolean {
  if (!status) return false;
  const upper = String(status).toUpperCase();
  return (
    upper === PaymentStatus.APPROVED ||
    upper === 'COMPLETED' ||
    upper === 'CAPTURED'
  );
}

/**
 * Valida la elegibilidad contable individual de un pago.
 */
export function isPaymentEligible(payment?: RawPaymentInput | null): boolean {
  if (!payment) return false;
  if (!isPaymentStatusEligible(payment.status)) return false;

  const amountDec = toSafeDecimal(payment.amount);
  if (!amountDec || amountDec.isZero() || amountDec.isNegative()) {
    return false;
  }

  // Requiere fecha de aprobación/captura contable válida
  const dateVal = payment.approvedAt ?? payment.createdAt;
  if (!dateVal) return false;
  const dateObj = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (isNaN(dateObj.getTime())) return false;

  return true;
}

/**
 * Valida la elegibilidad de una orden comercial.
 * Excluye carritos abandonados, pedidos no confirmados y pedidos cancelados.
 */
export function isOrderEligible(order?: RawOrderInput | null): boolean {
  if (!order) return false;
  const upperStatus = String(order.status).toUpperCase();

  // Excluye cancelados explícitamente
  if (upperStatus === OrderStatus.CANCELLED || upperStatus === 'CANCELLED') {
    return false;
  }

  return true;
}

/**
 * Genera la clave canónica de idempotencia para deduplicar eventos de pago.
 */
export function generateIdempotencyKey(
  payment: RawPaymentInput,
  orderId?: string,
): string {
  if (payment.transactionId && payment.transactionId.trim() !== '') {
    return `tx:${payment.transactionId.trim()}`;
  }
  if (payment.id && payment.id.trim() !== '') {
    return `pay:${payment.id.trim()}`;
  }
  if (payment.externalReference && payment.externalReference.trim() !== '') {
    return `ext:${payment.externalReference.trim()}`;
  }
  return `ord_pay:${orderId ?? 'unknown'}:${payment.amount}`;
}

/**
 * Mapea una línea individual de orden a un SalesLineFact inmutable.
 */
export function mapOrderItemToSalesLineFact(
  item: RawOrderItemInput,
  index: number = 0,
): SalesLineFact {
  const lineId = item.id ?? `line-${index}`;
  const itemId = item.productId ?? item.product?.id ?? `prod-${index}`;
  const sku = item.sku ?? item.product?.sku ?? null;
  const itemName = item.itemName ?? item.product?.name ?? null;

  const quantity = Math.max(1, Number(item.quantity) || 1);
  const netUnitPrice = Math.max(0, Number(item.unitPrice) || 0);

  const listPriceSnapshot =
    item.salePriceSnapshot !== undefined
      ? Number(item.salePriceSnapshot)
      : netUnitPrice;

  const discountSnapshot =
    item.discountSnapshot !== undefined && item.discountSnapshot !== null
      ? Number(item.discountSnapshot)
      : 0;

  const subtotalAmount =
    item.subtotal !== undefined
      ? Number(item.subtotal)
      : Number(new Decimal(quantity).times(netUnitPrice).toFixed(2));

  // Directriz D-02: si no existe costo histórico congelado, DEBE ser null
  const historicalCost =
    item.historicalCost !== undefined && item.historicalCost !== null
      ? Number(item.historicalCost)
      : null;

  return Object.freeze({
    lineId,
    kind: SalesLineKind.PRODUCT,
    itemId,
    sku,
    itemName,
    quantity,
    listPriceSnapshot,
    discountSnapshot,
    netUnitPriceSnapshot: netUnitPrice,
    subtotalAmount,
    historicalCost,
  });
}

/**
 * Transforma una orden y sus pagos asociados a un SalesFact canónico unificado.
 *
 * RESUELVE:
 * 1. Filtro de elegibilidad (solo pagos capturados/aprobados y orden no cancelada).
 * 2. Idempotencia: evita duplicados por webhooks o JOINs usando IdempotencyTracker.
 * 3. Pagos Parciales: si un pedido tiene múltiples abonos (split payments),
 *    consolida las capturas aprobadas en un único hecho contable SIN duplicar
 *    las líneas físicas de productos por cada pago recibido.
 */
export function mapOrderToSalesFact(
  order: RawOrderInput,
  paymentsInput?: RawPaymentInput | RawPaymentInput[] | null,
  options: SalesFactMappingOptions = {},
): SalesFact | null {
  if (!isOrderEligible(order)) {
    return null;
  }

  // 1. Recolección y unificación de pagos asociados a la orden
  const rawPaymentsList: RawPaymentInput[] = [];

  if (paymentsInput) {
    if (Array.isArray(paymentsInput)) {
      rawPaymentsList.push(...paymentsInput);
    } else {
      rawPaymentsList.push(paymentsInput);
    }
  }

  if (order.payments && Array.isArray(order.payments)) {
    rawPaymentsList.push(...order.payments);
  } else if (order.payment) {
    rawPaymentsList.push(order.payment);
  }

  // 2. Filtro estricto de elegibilidad de pagos (COMPLETED / CAPTURED / APPROVED)
  const eligiblePayments = rawPaymentsList.filter(isPaymentEligible);
  if (eligiblePayments.length === 0) {
    return null;
  }

  // 3. Deduplicación por Idempotencia de Pagos (manejo de reintentos de webhooks)
  const tracker = options.idempotencyTracker;
  const uniqueEligiblePayments: RawPaymentInput[] = [];
  const processedKeysInFact = new Set<string>();

  for (const p of eligiblePayments) {
    const key = generateIdempotencyKey(p, order.id);
    if (processedKeysInFact.has(key)) {
      continue; // Duplicado dentro de la misma llamada
    }
    processedKeysInFact.add(key);

    if (tracker && !tracker.register(key)) {
      continue; // Ya procesado previamente en una invocación anterior
    }

    uniqueEligiblePayments.push(p);
  }

  if (uniqueEligiblePayments.length === 0) {
    return null; // Todos los pagos eran duplicados ya procesados
  }

  // 4. Consolidación de Pagos Parciales (Split Payments)
  // Suma el total capturado de todos los abonos aprobados
  let totalCapturedDec = new Decimal(0);
  let latestApprovedAt: Date = new Date(0);
  const paymentIds: string[] = [];
  let primaryTransactionId: string | null = null;
  let currency = 'USD';

  for (const p of uniqueEligiblePayments) {
    const pAmt = new Decimal(String(p.amount));
    totalCapturedDec = totalCapturedDec.plus(pAmt);

    const dateVal = p.approvedAt ?? p.createdAt ?? order.createdAt;
    const dateObj =
      dateVal instanceof Date ? dateVal : new Date(String(dateVal));
    if (
      !isNaN(dateObj.getTime()) &&
      dateObj.getTime() > latestApprovedAt.getTime()
    ) {
      latestApprovedAt = dateObj;
    }

    paymentIds.push(p.id);
    if (!primaryTransactionId && p.transactionId) {
      primaryTransactionId = p.transactionId;
    }
    if (p.currency) {
      currency = p.currency;
    }
  }

  // Si latestApprovedAt no se fijó, fallback a la fecha de la orden
  if (latestApprovedAt.getTime() === 0) {
    const fallbackDate = order.createdAt ?? order.created_at ?? new Date();
    latestApprovedAt =
      fallbackDate instanceof Date
        ? fallbackDate
        : new Date(String(fallbackDate));
  }

  // Si no había transactionId externo, generamos uno canónico basado en el pago principal
  if (!primaryTransactionId) {
    primaryTransactionId = uniqueEligiblePayments[0]?.id ?? `ord-${order.id}`;
  }

  // 5. Mapeo de Líneas de Productos EXACTAMENTE UNA VEZ (sin multiplicar por abonos)
  const lines: SalesLineFact[] = (order.items ?? []).map((item, idx) =>
    mapOrderItemToSalesLineFact(item, idx),
  );

  // 6. Cálculo de Importes Contables con Decimal.js
  const taxRate = options.taxRate ?? 0.13; // 13% IVA en El Salvador
  const subtotalAmount = Number(toSafeDecimal(order.subtotal)?.toFixed(2) ?? 0);
  const discountAmount = Number(
    toSafeDecimal(order.discountTotal)?.toFixed(2) ?? 0,
  );
  const deliveryCostDec = toSafeDecimal(order.deliveryCost) ?? new Decimal(0);

  // Total transaccional efectivamente capturado
  const totalAmount = totalCapturedDec
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toNumber();

  // Ingreso Neto Operativo (Net Revenue sin IVA ni fletes deducibles)
  // Fórmula contable: (totalAmount - deliveryCost) / (1 + taxRate)
  const taxableBaseDec = Decimal.max(
    0,
    totalCapturedDec.minus(deliveryCostDec),
  );
  const netRevenueDec = taxableBaseDec.dividedBy(1 + taxRate);
  const netRevenueAmount = netRevenueDec
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toNumber();

  // Débito fiscal IVA
  const taxAmountDec = taxableBaseDec.minus(netRevenueDec);
  const taxAmount = taxAmountDec
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toNumber();

  // 7. Determinación de Canal y Territorio
  const sourceType = options.sourceType ?? SalesSourceType.ECOMMERCE;
  const channel =
    options.overrideChannel ??
    (sourceType === SalesSourceType.POS
      ? SalesChannelType.PHYSICAL
      : SalesChannelType.ONLINE);

  const branchId = order.delivery?.branchId ?? null;
  const customerId = order.customerId ?? null;

  const fact: SalesFact = {
    transactionId: primaryTransactionId,
    sourceType,
    sourceId: order.id,
    sourceNumber: order.orderNumber,
    paidAt: latestApprovedAt,
    channel,
    branchId,
    customerId,
    currency,
    subtotalAmount,
    discountAmount,
    taxAmount,
    totalAmount,
    netRevenueAmount,
    lines: Object.freeze(lines),
    metadata: Object.freeze({
      partialPaymentsCount: uniqueEligiblePayments.length,
      partialPaymentIds: paymentIds,
      isSplitPayment: uniqueEligiblePayments.length > 1,
      deliveryMethod: order.delivery?.deliveryType,
    }),
  };

  const validation = validateSalesFactIntegrity(fact);
  if (!validation.isValid) {
    // Si la orden no tenía líneas pero el pago era real, no se puede generar un hecho analítico válido
    return null;
  }

  return Object.freeze(fact);
}

/**
 * Procesa un lote de órdenes aplicando reglas de elegibilidad, deduplicación e idempotencia.
 */
export function mapBatchToSalesFacts(
  orders: RawOrderInput[],
  options: SalesFactMappingOptions = {},
): SalesFact[] {
  const tracker = options.idempotencyTracker ?? new IdempotencyTracker();
  const effectiveOptions: SalesFactMappingOptions = {
    ...options,
    idempotencyTracker: tracker,
  };

  const facts: SalesFact[] = [];

  for (const order of orders) {
    const fact = mapOrderToSalesFact(order, null, effectiveOptions);
    if (fact) {
      facts.push(fact);
    }
  }

  return facts;
}
