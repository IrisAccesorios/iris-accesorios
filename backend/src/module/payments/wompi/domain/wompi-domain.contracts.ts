import { OrderStatus } from '../../../orders/enums/order-status.enum';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentMethod } from '../../enums/payment-method.enum';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import type { WompiOutboxEventRecord } from './wompi-outbox-events.constants';

export enum PaymentTransitionOrigin {
  WEBHOOK_VERIFIED_VIA_API = 'WEBHOOK_VERIFIED_VIA_API',
  RECONCILIATION_VERIFIED_VIA_API = 'RECONCILIATION_VERIFIED_VIA_API',
  BROWSER_REDIRECT = 'BROWSER_REDIRECT',
  CHECKOUT_CREATION = 'CHECKOUT_CREATION',
  CARD_SIMULATION = 'CARD_SIMULATION',
  ADMIN_MANUAL = 'ADMIN_MANUAL',
}

export type VerifiedWompiEvidenceSource =
  | PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API
  | PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API;

export interface VerifiedWompiPaymentEvidence {
  readonly source: VerifiedWompiEvidenceSource;
  readonly provider: PaymentProvider;
  readonly transactionId: string;
  readonly authorizationCode: string;
  readonly verifiedAmountCents: number;
  readonly currency: 'USD';
  readonly isProduction: boolean;
  readonly externalLinkId?: string | null;
  readonly merchantReference?: string | null;
  readonly verifiedAt: Date;
}

export enum PaymentIncidentType {
  LATE_PAYMENT_AFTER_CANCELLATION = 'LATE_PAYMENT_AFTER_CANCELLATION',
  LATE_PAYMENT_WITHOUT_STOCK = 'LATE_PAYMENT_WITHOUT_STOCK',
  DUPLICATE_CONFIRMED_DIFFERENT_TRANSACTION = 'DUPLICATE_CONFIRMED_DIFFERENT_TRANSACTION',
}

export enum PaymentIncidentStatus {
  OPEN = 'OPEN',
  UNDER_REVIEW = 'UNDER_REVIEW',
  RESOLVED = 'RESOLVED',
}

export interface LatePaymentIncidentRecord {
  readonly incidentType: PaymentIncidentType;
  readonly status: PaymentIncidentStatus;
  readonly orderId: string;
  readonly paymentId: string;
  readonly paymentAttemptId?: string | null;
  readonly transactionId: string;
  readonly authorizationCode: string;
  readonly amountCents: number;
  readonly currency: 'USD';
  readonly bankVerifiedAt: Date;
  readonly orderStatusAtDetection: OrderStatus;
  readonly requiresManualReview: true;
  readonly confirmOrderAllowed: false;
  readonly automaticRefundAllowed: false;
  readonly summary: string;
}

export interface WompiAttemptStateSnapshot {
  readonly id: string;
  readonly status: PaymentAttemptStatus;
  readonly externalLinkId?: string | null;
  readonly merchantReference?: string | null;
  readonly expiresAt: Date;
}

export interface WompiOrderPaymentSnapshot {
  readonly orderId: string;
  readonly orderNumber?: string;
  readonly orderStatus: OrderStatus;
  readonly paymentId: string;
  readonly paymentMethod: PaymentMethod;
  readonly paymentStatus: PaymentStatus;
  readonly expectedAmountCents: number;
  readonly currency: string;
  readonly isProduction: boolean;
  readonly hasAvailableStock: boolean;
  readonly confirmedTransactionId?: string | null;
  readonly reservationConsumedAt?: Date | null;
  readonly customerId?: string | null;
  readonly correlationId?: string | null;
  readonly activeAttempt?: WompiAttemptStateSnapshot | null;
}

export interface WompiCheckoutInitializationDecision {
  readonly orderStatus: OrderStatus.NEW;
  readonly paymentStatus: PaymentStatus.PENDING;
  readonly attemptStatus: PaymentAttemptStatus.CREATING;
}

export interface WompiAmbiguousOutcomeDecision {
  readonly nextAttemptStatus: PaymentAttemptStatus.UNKNOWN;
  readonly nextPaymentStatus: PaymentStatus.PENDING;
  readonly nextOrderStatus: OrderStatus;
  readonly shouldReleaseInventory: false;
  readonly outboxEvents: readonly WompiOutboxEventRecord[];
}

export interface WompiApprovalDecision {
  readonly outcome: 'APPROVED' | 'IDEMPOTENT_NOOP' | 'LATE_INCIDENT';
  readonly nextOrderStatus: OrderStatus;
  readonly nextPaymentStatus: PaymentStatus;
  readonly nextAttemptStatus: PaymentAttemptStatus;
  readonly shouldConsumeInventoryReservation: boolean;
  readonly shouldRecordCustomerMetrics: boolean;
  readonly shouldCreateReceiptPending: boolean;
  readonly incident?: LatePaymentIncidentRecord;
  readonly outboxEvents: readonly WompiOutboxEventRecord[];
}

export interface WompiCancellationDecision {
  readonly allowed: boolean;
  readonly nextOrderStatus: OrderStatus;
  readonly nextPaymentStatus: PaymentStatus;
  readonly nextAttemptStatus?: PaymentAttemptStatus;
  readonly shouldReleaseInventory: boolean;
  readonly outboxEvents: readonly WompiOutboxEventRecord[];
}

/**
 * Contratos de servicio desacoplados para implementación en Día 2 y Día 3.
 */
export interface WompiCheckoutOrchestratorContract {
  initiateCheckout(command: {
    orderId: string;
    paymentId: string;
    expectedAmountCents: number;
    currency: 'USD';
    correlationId?: string | null;
  }): Promise<{
    attemptId: string;
    paymentUrl: string;
    expiresAt: Date;
  }>;

  retryCheckoutAttempt(command: {
    orderId: string;
    paymentId: string;
    correlationId?: string | null;
  }): Promise<{
    attemptId: string;
    paymentUrl: string;
    expiresAt: Date;
  }>;
}

export interface WompiPaymentFinalizerContract {
  finalizeApprovedPayment(command: {
    snapshot: WompiOrderPaymentSnapshot;
    evidence: VerifiedWompiPaymentEvidence;
  }): Promise<WompiApprovalDecision>;

  finalizeRejectedOrExpiredAttempt(command: {
    snapshot: WompiOrderPaymentSnapshot;
    terminalStatus:
      | PaymentAttemptStatus.FAILED
      | PaymentAttemptStatus.EXPIRED
      | PaymentAttemptStatus.DISABLED;
    cancelOrder: boolean;
  }): Promise<WompiCancellationDecision>;
}

export interface WompiReconciliationWorkerContract {
  reconcilePendingBatch(
    now: Date,
    batchSize: number,
  ): Promise<{
    inspected: number;
    approved: number;
    expiredOrFailed: number;
    stillUnknown: number;
  }>;
}

export interface WompiReceiptPersistenceContract {
  enqueueReceiptForApprovedPayment(command: {
    orderId: string;
    paymentId: string;
    paymentAttemptId?: string | null;
    evidence: VerifiedWompiPaymentEvidence;
  }): Promise<{ receiptId: string }>;
}
