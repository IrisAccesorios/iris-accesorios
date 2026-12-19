import { ORDER_STATUS_CHANGED } from '../../../orders/constants/order-events.constants';
import { OrderStatus } from '../../../orders/enums/order-status.enum';
import type { PaymentIncidentType } from './wompi-domain.contracts';

export const WOMPI_OUTBOX_EVENTS = {
  ORDER_STATUS_CHANGED,
  PAYMENT_WOMPI_APPROVED: 'payment.wompi.approved',
  PAYMENT_WOMPI_LATE_INCIDENT: 'payment.wompi.late_incident',
} as const;

export type WompiOutboxEventName =
  (typeof WOMPI_OUTBOX_EVENTS)[keyof typeof WOMPI_OUTBOX_EVENTS];

export interface WompiOrderStatusChangedOutboxPayload {
  readonly orderId: string;
  readonly orderNumber?: string;
  readonly previousStatus: OrderStatus;
  readonly newStatus: OrderStatus;
  readonly customerId?: string | null;
  readonly reason: string;
  readonly occurredAt: string;
}

export interface PaymentWompiApprovedOutboxPayload {
  readonly orderId: string;
  readonly paymentId: string;
  readonly paymentAttemptId?: string | null;
  readonly transactionId: string;
  readonly authorizationCode: string;
  readonly amountCents: number;
  readonly currency: 'USD';
  readonly customerId?: string | null;
  readonly verifiedAt: string;
}

export interface PaymentWompiLateIncidentOutboxPayload {
  readonly incidentType: PaymentIncidentType;
  readonly orderId: string;
  readonly paymentId: string;
  readonly paymentAttemptId?: string | null;
  readonly transactionId: string;
  readonly authorizationCode: string;
  readonly amountCents: number;
  readonly currency: 'USD';
  readonly orderStatusAtDetection: OrderStatus;
  readonly verifiedAt: string;
}

export type WompiOutboxEventRecord =
  | {
      readonly eventType: typeof WOMPI_OUTBOX_EVENTS.ORDER_STATUS_CHANGED;
      readonly emitOnlyAfterCommit: true;
      readonly idempotencyKey: string;
      readonly payload: WompiOrderStatusChangedOutboxPayload;
    }
  | {
      readonly eventType: typeof WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_APPROVED;
      readonly emitOnlyAfterCommit: true;
      readonly idempotencyKey: string;
      readonly payload: PaymentWompiApprovedOutboxPayload;
    }
  | {
      readonly eventType: typeof WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_LATE_INCIDENT;
      readonly emitOnlyAfterCommit: true;
      readonly idempotencyKey: string;
      readonly payload: PaymentWompiLateIncidentOutboxPayload;
    };

export const WOMPI_OUTBOX_CONSUMERS_MAP = Object.freeze({
  [WOMPI_OUTBOX_EVENTS.ORDER_STATUS_CHANGED]: {
    consumers: [
      'OrderEventsPublisherService',
      'OrderStatusNotificationListener',
    ],
    triggerCondition:
      'Transición atómica NEW -> PENDING o NEW -> CANCELLED tras commit.',
    idempotencyRule: 'order_id + previous_status -> new_status',
  },
  [WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_APPROVED]: {
    consumers: [
      'WompiReceiptRecoveryWorker',
      'CartCheckoutCleanupHandler',
      'CustomerOrderConfirmationNotification',
    ],
    triggerCondition:
      'Pago WOMPI confirmado con evidencia bancaria verificada tras commit.',
    idempotencyRule: 'payment.wompi.approved:<paymentId>:<transactionId>',
  },
  [WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_LATE_INCIDENT]: {
    consumers: [
      'WompiReceiptRecoveryWorker',
      'OperationsLatePaymentAlertHandler',
    ],
    triggerCondition:
      'Evidencia APPROVED recibida sobre orden CANCELLED o sin existencias disponibles tras commit.',
    idempotencyRule: 'payment.wompi.late_incident:<orderId>:<transactionId>',
  },
});

export function buildWompiOutboxIdempotencyKey(
  eventType: WompiOutboxEventName,
  primaryId: string,
  secondaryId: string,
): string {
  return `${eventType}:${primaryId}:${secondaryId}`;
}
