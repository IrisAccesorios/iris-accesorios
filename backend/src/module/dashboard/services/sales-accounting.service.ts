import { Injectable } from '@nestjs/common';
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
import {
  IdempotencyTracker,
  RawOrderInput,
  RawPaymentInput,
  SalesFactMappingOptions,
  mapOrderItemToSalesLineFact,
} from '../mappers/sales-fact.mapper';
import { toSafeDecimal } from '../utils/metric-calculator.util';

/**
 * Evidencia disponible para clasificar el canal de venta de forma auditable.
 */
export interface ChannelEvidenceInput {
  readonly sourceType?: SalesSourceType | string | null;
  readonly channelHint?: SalesChannelType | string | null;
  readonly branchId?: string | null;
  readonly terminalId?: string | null;
  readonly cashierId?: string | null;
  readonly isPosTerminal?: boolean | null;
  readonly ipAddress?: string | null;
  readonly userAgent?: string | null;
  readonly deliveryType?: string | null;
}

/**
 * Entrada de datos de un reembolso o reverso contable.
 */
export interface RawRefundInput {
  readonly id: string;
  readonly paymentId?: string;
  readonly orderId?: string;
  readonly amount: number | string;
  readonly status?: PaymentStatus | string;
  readonly refundedAt: Date | string;
  readonly transactionReference?: string | null;
  readonly reason?: string | null;
  readonly returnedItems?: Array<{
    productId: string;
    quantity: number;
    unitPrice?: number | string;
  }>;
}

/**
 * Resultado del particionamiento de líneas de venta según impacto en inventario.
 */
export interface InventoryPartitionResult {
  /** Renglones que representan mercancía física sujeta a control de existencias */
  readonly inventoryAffectingLines: ReadonlyArray<SalesLineFact>;
  /** Renglones intangibles (servicios, fletes, garantías) excluidos de stock */
  readonly serviceExemptLines: ReadonlyArray<SalesLineFact>;
  /** Cantidad total de unidades físicas a afectar en el almacén */
  readonly totalPhysicalUnits: number;
  /** Cantidad de conceptos de servicios facturados */
  readonly totalServicesCount: number;
}

/**
 * Auditoría de integridad contable ante borrado lógico (Soft-Delete).
 */
export interface HistoricalSoftDeleteAudit {
  /** Indica si el hecho de venta histórico se mantiene legal y contablemente válido */
  readonly isHistoricalSaleValid: boolean;
  /** Indica si la entidad subyacente (producto/cliente) fue borrada lógicamente después */
  readonly wasEntitySoftDeleted: boolean;
  /** Fecha en la que ocurrió el soft-delete */
  readonly softDeletedAt: Date | null;
  /** Fecha contable de la venta original */
  readonly saleOccurredAt: Date;
  /** Indica si la información está respaldada por un snapshot congelado inmutable */
  readonly preservedBySnapshot: boolean;
  /** Diagnóstico para auditoría */
  readonly auditMessage: string;
}

/**
 * Resumen consolidado tras procesar hechos de venta y reembolsos.
 */
export interface SalesAggregationResult {
  readonly grossRevenue: number;
  readonly totalRefunds: number;
  readonly netRevenue: number;
  readonly salesCount: number;
  readonly refundsCount: number;
  readonly netTransactionsCount: number;
}

/**
 * Normaliza el canal de venta cumpliendo estrictamente con la política antimanipulación.
 *
 * REGLAS:
 * 1. PHYSICAL: Si existe evidencia probatoria de terminal POS, caja presencial o sucursal.
 * 2. ONLINE: Si existe evidencia probatoria de checkout web, app móvil o pasarela digital.
 * 3. UNKNOWN: Si no existe evidencia comprobable que certifique el canal.
 *    (PROHIBIDO falsear o asumir ONLINE por defecto).
 */
export function resolveSalesChannel(
  evidence?: ChannelEvidenceInput | null,
): SalesChannelType {
  if (!evidence) {
    return SalesChannelType.UNKNOWN;
  }

  // 1. Verificación de Canal Físico (POS)
  const isExplicitPosSource =
    evidence.sourceType === SalesSourceType.POS ||
    String(evidence.sourceType).toUpperCase() === 'POS';

  const hasPosHardwareEvidence =
    Boolean(evidence.terminalId && evidence.terminalId.trim() !== '') ||
    Boolean(evidence.cashierId && evidence.cashierId.trim() !== '') ||
    evidence.isPosTerminal === true;

  if (isExplicitPosSource || hasPosHardwareEvidence) {
    return SalesChannelType.PHYSICAL;
  }

  // 2. Verificación de Canal Digital (ONLINE)
  const isExplicitEcommerceSource =
    evidence.sourceType === SalesSourceType.ECOMMERCE ||
    String(evidence.sourceType).toUpperCase() === 'ECOMMERCE';

  const hasDigitalFootprint =
    Boolean(evidence.ipAddress && evidence.ipAddress.trim() !== '') ||
    Boolean(evidence.userAgent && evidence.userAgent.trim() !== '');

  if (isExplicitEcommerceSource || hasDigitalFootprint) {
    return SalesChannelType.ONLINE;
  }

  // 3. Hints explícitos verificados
  if (evidence.channelHint === SalesChannelType.PHYSICAL) {
    return SalesChannelType.PHYSICAL;
  }
  if (evidence.channelHint === SalesChannelType.ONLINE) {
    return SalesChannelType.ONLINE;
  }

  // 4. Política Antimanipulación: Preservar UNKNOWN ante falta de trazabilidad fehaciente
  return SalesChannelType.UNKNOWN;
}

/**
 * Aísla los renglones de venta que afectan existencias físicas de inventario.
 *
 * REGLA CONTABLE / ALMACÉN:
 * - `SalesLineKind.PRODUCT`: Afecta existencias, genera reservas y movimientos de Kardex.
 * - `SalesLineKind.SERVICE`: Conceptos intangibles (flete, armado, garantía).
 *   SÍ generan ingresos contables, pero DEBEN ser estrictamente excluidos del módulo de almacén.
 */
export function partitionSalesLinesByInventoryImpact(
  lines: ReadonlyArray<SalesLineFact>,
): InventoryPartitionResult {
  const inventoryAffectingLines: SalesLineFact[] = [];
  const serviceExemptLines: SalesLineFact[] = [];
  let totalPhysicalUnits = 0;
  let totalServicesCount = 0;

  for (const line of lines) {
    if (line.kind === SalesLineKind.PRODUCT) {
      inventoryAffectingLines.push(line);
      totalPhysicalUnits += Math.max(0, line.quantity);
    } else {
      serviceExemptLines.push(line);
      totalServicesCount += Math.max(0, line.quantity);
    }
  }

  return {
    inventoryAffectingLines: Object.freeze(inventoryAffectingLines),
    serviceExemptLines: Object.freeze(serviceExemptLines),
    totalPhysicalUnits,
    totalServicesCount,
  };
}

/**
 * Evalúa si una entidad dada de baja lógicamente (soft-delete) invalida una venta histórica.
 *
 * DIRECTRIZ CONTABLE:
 * Un hecho de venta devengado en el pasado es inmutable y legalmente vinculante.
 * Si el producto o cliente fue dado de baja posteriormente (`deleted_at IS NOT NULL`),
 * el registro de venta DEBE preservarse intacto mediante sus snapshots congelados.
 */
export function validateHistoricalSoftDelete(params: {
  entityId: string;
  deletedAt?: Date | string | null;
  saleOccurredAt: Date | string;
  hasImmutableSnapshot: boolean;
}): HistoricalSoftDeleteAudit {
  const saleDate =
    params.saleOccurredAt instanceof Date
      ? params.saleOccurredAt
      : new Date(params.saleOccurredAt);

  let softDeletedDate: Date | null = null;
  if (params.deletedAt) {
    softDeletedDate =
      params.deletedAt instanceof Date
        ? params.deletedAt
        : new Date(params.deletedAt);
  }

  const wasEntitySoftDeleted =
    softDeletedDate !== null && !isNaN(softDeletedDate.getTime());

  if (!wasEntitySoftDeleted) {
    return {
      isHistoricalSaleValid: true,
      wasEntitySoftDeleted: false,
      softDeletedAt: null,
      saleOccurredAt: saleDate,
      preservedBySnapshot: params.hasImmutableSnapshot,
      auditMessage:
        'Entidad activa: registro histórico plenamente consistente.',
    };
  }

  // La entidad fue dada de baja con posterioridad a la venta
  const deletedAfterSale =
    softDeletedDate !== null && softDeletedDate.getTime() >= saleDate.getTime();

  return {
    isHistoricalSaleValid: true, // Siempre válida por inmutabilidad contable
    wasEntitySoftDeleted: true,
    softDeletedAt: softDeletedDate,
    saleOccurredAt: saleDate,
    preservedBySnapshot: params.hasImmutableSnapshot,
    auditMessage: deletedAfterSale
      ? `Entidad ${params.entityId} dada de baja lógicamente con posterioridad a la venta. Snapshot congelado preserva fidelidad financiera.`
      : `Entidad ${params.entityId} registrada con fecha de baja anterior a la venta; snapshot congelado auditable requerido.`,
  };
}

/**
 * Mapea un reembolso o reverso contable a un SalesFact negativo inmutable.
 *
 * TRATAMIENTO DE REVERSOS (REFUNDS):
 * - Imputación Temporal: Se traza estrictamente en la fecha en que se aprueba el reverso (`refundedAt`),
 *   NO en la fecha de la venta original. Esto evita alterar retroactivamente períodos fiscales cerrados.
 * - Importes Negativos: Representa la salida de fondos y deducción de ingreso neto y débito fiscal IVA.
 * - Idempotencia: Usa clave `ref:<paymentId>` o `ref:<refundId>` para prevenir duplicación por webhooks.
 */
export function mapRefundToSalesFact(
  order: RawOrderInput,
  payment: RawPaymentInput,
  options: SalesFactMappingOptions & {
    refundApprovedAt?: Date | string | null;
    refundAmount?: number | string | null;
    refundId?: string | null;
    refundReason?: string | null;
  } = {},
): SalesFact | null {
  // 1. Determinar fecha contable del reverso
  const refundDateRaw =
    options.refundApprovedAt ??
    payment.refundedAt ??
    payment.approvedAt ??
    new Date();

  const refundApprovedAt =
    refundDateRaw instanceof Date
      ? refundDateRaw
      : new Date(String(refundDateRaw));

  if (isNaN(refundApprovedAt.getTime())) {
    return null;
  }

  // 2. Determinar monto del reverso (debe ser estrictamente positivo en la entrada para invertirse)
  const positiveAmountDec = toSafeDecimal(
    options.refundAmount ?? payment.amount,
  );
  if (
    !positiveAmountDec ||
    positiveAmountDec.isZero() ||
    positiveAmountDec.isNegative()
  ) {
    return null;
  }

  // 3. Idempotencia del reembolso
  const tracker = options.idempotencyTracker;
  const refundUniqueId =
    options.refundId ??
    payment.transactionId ??
    payment.id ??
    `ord-ref-${order.id}`;

  const idempotencyKey = `ref:${refundUniqueId.trim()}`;
  if (tracker && !tracker.register(idempotencyKey)) {
    return null; // Reintento de webhook de reembolso ya procesado
  }

  // 4. Cálculos Contables Negativos con Decimal.js (ROUND_HALF_UP)
  const taxRate = options.taxRate ?? 0.13; // 13% IVA
  const negativeTotalDec = positiveAmountDec.negated();
  const totalAmount = negativeTotalDec
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toNumber();

  // Base imponible del reverso
  const negativeNetRevenueDec = negativeTotalDec.dividedBy(1 + taxRate);
  const netRevenueAmount = negativeNetRevenueDec
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toNumber();

  // Débito fiscal IVA a reintegrar / deducir
  const taxAmount = negativeTotalDec
    .minus(negativeNetRevenueDec)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toNumber();

  // Subtotal negativo proporcional
  const subtotalAmount = totalAmount;

  // 5. Renglones del reverso (reflejando la devolución contable)
  const originalItems = order.items ?? [];
  const lines: SalesLineFact[] =
    originalItems.length > 0
      ? originalItems.map((item, idx) => {
          const originalLine = mapOrderItemToSalesLineFact(item, idx);
          // Renglón de reverso con cantidad negativa o subtotal ajustado
          return Object.freeze({
            ...originalLine,
            lineId: `ref-line-${originalLine.lineId}`,
            quantity: -Math.abs(originalLine.quantity),
            subtotalAmount: -Math.abs(originalLine.subtotalAmount),
          });
        })
      : [
          Object.freeze({
            lineId: `ref-adjustment-${refundUniqueId}`,
            kind: SalesLineKind.SERVICE,
            itemId: 'refund-adjustment-item',
            sku: 'REFUND-ADJUSTMENT',
            itemName: options.refundReason ?? 'Reverso de Pago Aprobado',
            quantity: -1,
            netUnitPriceSnapshot: positiveAmountDec.toNumber(),
            subtotalAmount: totalAmount,
            historicalCost: null,
          }),
        ];

  // 6. Canal de comercialización
  const channel = resolveSalesChannel({
    sourceType: options.sourceType,
    channelHint: options.overrideChannel,
    branchId: order.delivery?.branchId,
  });

  const refundFact: SalesFact = {
    transactionId: `ref:${refundUniqueId}`,
    sourceType: options.sourceType ?? SalesSourceType.ECOMMERCE,
    sourceId: order.id,
    sourceNumber: order.orderNumber,
    paidAt: refundApprovedAt,
    channel,
    branchId: order.delivery?.branchId ?? null,
    customerId: order.customerId ?? null,
    currency: payment.currency ?? 'USD',
    subtotalAmount,
    discountAmount: 0,
    taxAmount,
    totalAmount,
    netRevenueAmount,
    lines: Object.freeze(lines),
    metadata: Object.freeze({
      isRefund: true,
      originalTransactionId: payment.transactionId ?? payment.id,
      originalPaymentId: payment.id,
      refundApprovedAt: refundApprovedAt.toISOString(),
      refundReason: options.refundReason ?? 'Devolución de fondos',
    }),
  };

  const validation = validateSalesFactIntegrity(refundFact, {
    allowNegativeAmounts: true,
  });
  if (!validation.isValid) {
    return null;
  }

  return Object.freeze(refundFact);
}

/**
 * Agrega hechos de venta y reembolsos aplicando la aritmética financiera segura de Decimal.js.
 * Previene la duplicación y asegura el balance neto exacto.
 */
export function aggregateSalesFacts(
  facts: ReadonlyArray<SalesFact>,
): SalesAggregationResult {
  let grossDec = new Decimal(0);
  let refundDec = new Decimal(0);
  let netRevenueDec = new Decimal(0);
  let salesCount = 0;
  let refundsCount = 0;

  for (const fact of facts) {
    const isRefund = fact.metadata?.isRefund === true || fact.totalAmount < 0;
    const amountDec = new Decimal(String(fact.totalAmount));

    if (isRefund) {
      refundDec = refundDec.plus(amountDec.abs());
      refundsCount++;
    } else {
      grossDec = grossDec.plus(amountDec);
      salesCount++;
    }

    netRevenueDec = netRevenueDec.plus(
      new Decimal(String(fact.netRevenueAmount)),
    );
  }

  const netTotalDec = grossDec.minus(refundDec);

  return {
    grossRevenue: grossDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    totalRefunds: refundDec
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toNumber(),
    netRevenue: netTotalDec
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toNumber(),
    salesCount,
    refundsCount,
    netTransactionsCount: salesCount - refundsCount,
  };
}

@Injectable()
export class SalesAccountingService {
  /**
   * Resuelve el canal auditable aplicando la regla antimanipulación.
   */
  resolveChannel(evidence?: ChannelEvidenceInput | null): SalesChannelType {
    return resolveSalesChannel(evidence);
  }

  /**
   * Separa renglones de venta físicos de intangibles para proteger el inventario.
   */
  partitionInventoryLines(
    lines: ReadonlyArray<SalesLineFact>,
  ): InventoryPartitionResult {
    return partitionSalesLinesByInventoryImpact(lines);
  }

  /**
   * Valida la consistencia histórica de entidades afectadas por soft-delete.
   */
  validateSoftDeleteConsistency(params: {
    entityId: string;
    deletedAt?: Date | string | null;
    saleOccurredAt: Date | string;
    hasImmutableSnapshot: boolean;
  }): HistoricalSoftDeleteAudit {
    return validateHistoricalSoftDelete(params);
  }

  /**
   * Genera un hecho contable negativo para un reverso o devolución.
   */
  processRefund(
    order: RawOrderInput,
    payment: RawPaymentInput,
    options?: SalesFactMappingOptions & {
      refundApprovedAt?: Date | string | null;
      refundAmount?: number | string | null;
      refundId?: string | null;
      refundReason?: string | null;
    },
  ): SalesFact | null {
    return mapRefundToSalesFact(order, payment, options);
  }

  /**
   * Consolida métricas netas combinando ventas positivas y reversos negativos.
   */
  aggregateSales(facts: ReadonlyArray<SalesFact>): SalesAggregationResult {
    return aggregateSalesFacts(facts);
  }
}
