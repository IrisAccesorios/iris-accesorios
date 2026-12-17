import { Injectable } from '@nestjs/common';
import { OrderStatus } from '../../../orders/enums/order-status.enum';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentMethod } from '../../enums/payment-method.enum';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import {
  assertValidPaymentAttemptTransition,
  isChargeablePaymentAttemptStatus,
} from './payment-attempt-state.policy';
import {
  WompiDomainErrorCode,
  WompiDomainException,
} from './wompi-domain-errors';
import {
  LatePaymentIncidentRecord,
  PaymentIncidentStatus,
  PaymentIncidentType,
  PaymentTransitionOrigin,
  VerifiedWompiPaymentEvidence,
  WompiAmbiguousOutcomeDecision,
  WompiApprovalDecision,
  WompiCancellationDecision,
  WompiCheckoutInitializationDecision,
  WompiOrderPaymentSnapshot,
} from './wompi-domain.contracts';
import {
  buildWompiOutboxIdempotencyKey,
  WOMPI_OUTBOX_EVENTS,
  WompiOutboxEventRecord,
} from './wompi-outbox-events.constants';

export interface EvaluateWompiCheckoutInput {
  readonly paymentMethod: PaymentMethod;
  readonly wompiEnabled: boolean;
  readonly requestedOrderStatus?: OrderStatus;
  readonly requestedPaymentStatus?: PaymentStatus;
}

@Injectable()
export class WompiPaymentStateMachineService {
  /**
   * Valida las invariantes iniciales del checkout Ecommerce para Wompi:
   * - Si `WOMPI_ENABLED=false`, falla de forma segura sin reactivar `CARD`.
   * - Prohíbe `CARD` en nuevas compras y exige inicio en `(NEW, PENDING, CREATING)`.
   * - Prohíbe terminantemente iniciar en `PaymentStatus.APPROVED`.
   */
  public evaluateWompiCheckoutInitialization(
    input: EvaluateWompiCheckoutInput,
  ): WompiCheckoutInitializationDecision {
    if (!input.wompiEnabled) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
        'La pasarela de pagos Wompi está deshabilitada operativamente.',
      );
    }

    if (input.paymentMethod === PaymentMethod.CARD) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_METHOD_NOT_ALLOWED,
        'El método legado CARD está bloqueado para nuevas compras Ecommerce.',
      );
    }

    if (input.paymentMethod !== PaymentMethod.WOMPI) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_METHOD_DISABLED,
        `El método ${input.paymentMethod} no corresponde al flujo Wompi.`,
      );
    }

    if (
      input.requestedPaymentStatus !== undefined &&
      input.requestedPaymentStatus !== PaymentStatus.PENDING
    ) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        'Un pago WOMPI no puede iniciar en estado distinto a PENDING ni aprobarse durante el checkout.',
      );
    }

    if (
      input.requestedOrderStatus !== undefined &&
      input.requestedOrderStatus !== OrderStatus.NEW
    ) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        'Una orden WOMPI debe iniciar obligatoriamente en OrderStatus.NEW.',
      );
    }

    return {
      orderStatus: OrderStatus.NEW,
      paymentStatus: PaymentStatus.PENDING,
      attemptStatus: PaymentAttemptStatus.CREATING,
    };
  }

  /**
   * Ante timeout, error de red o 5xx externo: pasa `PaymentAttempt` a `UNKNOWN`,
   * preserva `Payment.status = PENDING` y prohíbe liberar inventario por suposición.
   */
  public evaluateExternalAmbiguousOutcome(
    snapshot: WompiOrderPaymentSnapshot,
  ): WompiAmbiguousOutcomeDecision {
    this.assertWompiOrder(snapshot);

    if (snapshot.paymentStatus === PaymentStatus.APPROVED) {
      throw new WompiDomainException(
        WompiDomainErrorCode.INVALID_PAYMENT_STATE_TRANSITION,
        'Un pago ya APPROVED no puede pasar a estado ambiguo.',
      );
    }

    if (snapshot.activeAttempt) {
      if (snapshot.activeAttempt.status !== PaymentAttemptStatus.UNKNOWN) {
        try {
          assertValidPaymentAttemptTransition(
            snapshot.activeAttempt.status,
            PaymentAttemptStatus.UNKNOWN,
          );
        } catch {
          throw new WompiDomainException(
            WompiDomainErrorCode.INVALID_PAYMENT_STATE_TRANSITION,
            `No se puede pasar intento ${snapshot.activeAttempt.status} a UNKNOWN.`,
          );
        }
      }
    }

    return {
      nextAttemptStatus: PaymentAttemptStatus.UNKNOWN,
      nextPaymentStatus: PaymentStatus.PENDING,
      nextOrderStatus: snapshot.orderStatus,
      shouldReleaseInventory: false,
      outboxEvents: [],
    };
  }

  /**
   * Evalúa la confirmación de pago contra evidencia bancaria verificada en Wompi.
   * Rechaza aprobaciones provenientes de redirect del navegador, creación de checkout,
   * simulación `CARD` o intervención manual sin evidencia.
   */
  public evaluateVerifiedApproval(
    snapshot: WompiOrderPaymentSnapshot,
    origin: PaymentTransitionOrigin,
    evidence?: VerifiedWompiPaymentEvidence | null,
    reservationAlreadyConsumedInDb = false,
  ): WompiApprovalDecision {
    this.assertWompiOrder(snapshot);

    if (
      origin !== PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API &&
      origin !== PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API
    ) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        `Origen de transición no autorizado (${origin}). Solo se aprueba con evidencia verificada vía API.`,
        { origin },
      );
    }

    if (!evidence || evidence.source !== origin) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        'Falta evidencia bancaria verificada consistente con el origen de confirmación.',
      );
    }

    this.assertValidVerifiedEvidence(snapshot, evidence);

    // Invariante 1: Un único pago confirmado por orden (idempotente si es el mismo transactionId)
    if (snapshot.paymentStatus === PaymentStatus.APPROVED) {
      if (snapshot.confirmedTransactionId === evidence.transactionId) {
        return {
          outcome: 'IDEMPOTENT_NOOP',
          nextOrderStatus: snapshot.orderStatus,
          nextPaymentStatus: PaymentStatus.APPROVED,
          nextAttemptStatus: PaymentAttemptStatus.APPROVED,
          shouldConsumeInventoryReservation: false,
          shouldRecordCustomerMetrics: false,
          shouldCreateReceiptPending: false,
          outboxEvents: [],
        };
      }

      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INCIDENT_CONFLICT,
        'La orden ya posee un pago APPROVED confirmado con un transactionId diferente.',
        {
          orderId: snapshot.orderId,
          incidentType:
            PaymentIncidentType.DUPLICATE_CONFIRMED_DIFFERENT_TRANSACTION,
        },
      );
    }

    // Pago tardío: orden ya cancelada o sin existencias disponibles -> incidencia auditable sin confirmar pedido
    if (
      snapshot.orderStatus === OrderStatus.CANCELLED ||
      !snapshot.hasAvailableStock
    ) {
      const incidentType =
        snapshot.orderStatus === OrderStatus.CANCELLED
          ? PaymentIncidentType.LATE_PAYMENT_AFTER_CANCELLATION
          : PaymentIncidentType.LATE_PAYMENT_WITHOUT_STOCK;

      const incident: LatePaymentIncidentRecord = {
        incidentType,
        status: PaymentIncidentStatus.OPEN,
        orderId: snapshot.orderId,
        paymentId: snapshot.paymentId,
        paymentAttemptId: snapshot.activeAttempt?.id ?? null,
        transactionId: evidence.transactionId,
        authorizationCode: evidence.authorizationCode,
        amountCents: evidence.verifiedAmountCents,
        currency: 'USD',
        bankVerifiedAt: evidence.verifiedAt,
        orderStatusAtDetection: snapshot.orderStatus,
        requiresManualReview: true,
        confirmOrderAllowed: false,
        automaticRefundAllowed: false,
        summary:
          incidentType === PaymentIncidentType.LATE_PAYMENT_AFTER_CANCELLATION
            ? 'Pago bancario verificado recibido cuando la orden ya estaba CANCELLED; requiere revisión operativa.'
            : 'Pago bancario verificado recibido sin existencias disponibles; pedido no confirmado para evitar sobreventa.',
      };

      const lateEvent: WompiOutboxEventRecord = {
        eventType: WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_LATE_INCIDENT,
        emitOnlyAfterCommit: true,
        idempotencyKey: buildWompiOutboxIdempotencyKey(
          WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_LATE_INCIDENT,
          snapshot.orderId,
          evidence.transactionId,
        ),
        payload: {
          incidentType,
          orderId: snapshot.orderId,
          paymentId: snapshot.paymentId,
          paymentAttemptId: snapshot.activeAttempt?.id ?? null,
          transactionId: evidence.transactionId,
          authorizationCode: evidence.authorizationCode,
          amountCents: evidence.verifiedAmountCents,
          currency: 'USD',
          orderStatusAtDetection: snapshot.orderStatus,
          verifiedAt: evidence.verifiedAt.toISOString(),
        },
      };

      return {
        outcome: 'LATE_INCIDENT',
        nextOrderStatus: snapshot.orderStatus,
        nextPaymentStatus: snapshot.paymentStatus,
        nextAttemptStatus: PaymentAttemptStatus.APPROVED,
        shouldConsumeInventoryReservation: false,
        shouldRecordCustomerMetrics: false,
        shouldCreateReceiptPending: true,
        incident,
        outboxEvents: [lateEvent],
      };
    }

    if (snapshot.orderStatus !== OrderStatus.NEW) {
      throw new WompiDomainException(
        WompiDomainErrorCode.INVALID_PAYMENT_STATE_TRANSITION,
        `No se puede aprobar pago sobre una orden en estado ${snapshot.orderStatus}.`,
      );
    }

    if (snapshot.paymentStatus !== PaymentStatus.PENDING) {
      throw new WompiDomainException(
        WompiDomainErrorCode.INVALID_PAYMENT_STATE_TRANSITION,
        `No se puede aprobar un pago en estado ${snapshot.paymentStatus}.`,
      );
    }

    // Invariante 2: Un único consumo de reserva de inventario por orden
    if (
      Boolean(snapshot.reservationConsumedAt) ||
      reservationAlreadyConsumedInDb
    ) {
      throw new WompiDomainException(
        WompiDomainErrorCode.RESERVATION_ALREADY_CONSUMED,
        'La reserva de inventario de esta orden ya fue consumida anteriormente.',
      );
    }

    if (snapshot.activeAttempt) {
      try {
        assertValidPaymentAttemptTransition(
          snapshot.activeAttempt.status,
          PaymentAttemptStatus.APPROVED,
        );
      } catch {
        throw new WompiDomainException(
          WompiDomainErrorCode.INVALID_PAYMENT_STATE_TRANSITION,
          `El intento en estado ${snapshot.activeAttempt.status} no puede transicionar a APPROVED.`,
        );
      }
    }

    const occurredAtIso = evidence.verifiedAt.toISOString();
    const outboxEvents: WompiOutboxEventRecord[] = [
      {
        eventType: WOMPI_OUTBOX_EVENTS.ORDER_STATUS_CHANGED,
        emitOnlyAfterCommit: true,
        idempotencyKey: buildWompiOutboxIdempotencyKey(
          WOMPI_OUTBOX_EVENTS.ORDER_STATUS_CHANGED,
          snapshot.orderId,
          `${OrderStatus.NEW}->${OrderStatus.PENDING}`,
        ),
        payload: {
          orderId: snapshot.orderId,
          orderNumber: snapshot.orderNumber,
          previousStatus: OrderStatus.NEW,
          newStatus: OrderStatus.PENDING,
          customerId: snapshot.customerId ?? null,
          reason: 'Pago Wompi verificado vía API',
          occurredAt: occurredAtIso,
        },
      },
      {
        eventType: WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_APPROVED,
        emitOnlyAfterCommit: true,
        idempotencyKey: buildWompiOutboxIdempotencyKey(
          WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_APPROVED,
          snapshot.paymentId,
          evidence.transactionId,
        ),
        payload: {
          orderId: snapshot.orderId,
          paymentId: snapshot.paymentId,
          paymentAttemptId: snapshot.activeAttempt?.id ?? null,
          transactionId: evidence.transactionId,
          authorizationCode: evidence.authorizationCode,
          amountCents: evidence.verifiedAmountCents,
          currency: 'USD',
          customerId: snapshot.customerId ?? null,
          verifiedAt: occurredAtIso,
        },
      },
    ];

    return {
      outcome: 'APPROVED',
      nextOrderStatus: OrderStatus.PENDING,
      nextPaymentStatus: PaymentStatus.APPROVED,
      nextAttemptStatus: PaymentAttemptStatus.APPROVED,
      shouldConsumeInventoryReservation: true,
      shouldRecordCustomerMetrics: true,
      shouldCreateReceiptPending: true,
      outboxEvents,
    };
  }

  /**
   * Evalúa si una orden WOMPI puede cancelarse y liberar stock.
   * Bloquea cancelación si el pago es APPROVED o si existe un intento abierto
   * (`CREATING`, `ACTIVE`, `UNKNOWN`) pendiente de verificación bancaria.
   */
  public evaluateOrderCancellation(
    snapshot: WompiOrderPaymentSnapshot,
    reason = 'Cancelación solicitada de orden pendiente',
    now: Date = new Date(),
  ): WompiCancellationDecision {
    this.assertWompiOrder(snapshot);

    if (
      snapshot.orderStatus === OrderStatus.DELIVERED ||
      snapshot.orderStatus === OrderStatus.CANCELLED
    ) {
      throw new WompiDomainException(
        WompiDomainErrorCode.INVALID_PAYMENT_STATE_TRANSITION,
        `No se puede cancelar una orden en estado terminal ${snapshot.orderStatus}.`,
      );
    }

    if (snapshot.paymentStatus === PaymentStatus.APPROVED) {
      throw new WompiDomainException(
        WompiDomainErrorCode.ORDER_CANCELLATION_BLOCKED_BY_PAYMENT,
        'No se puede cancelar ni liberar inventario porque el pago ya está APPROVED.',
      );
    }

    if (
      snapshot.activeAttempt &&
      isChargeablePaymentAttemptStatus(snapshot.activeAttempt.status)
    ) {
      throw new WompiDomainException(
        WompiDomainErrorCode.ORDER_CANCELLATION_BLOCKED_BY_PAYMENT,
        `No se puede cancelar mientras exista un intento en estado ${snapshot.activeAttempt.status} sin conciliar.`,
      );
    }

    return {
      allowed: true,
      nextOrderStatus: OrderStatus.CANCELLED,
      nextPaymentStatus: PaymentStatus.CANCELLED,
      nextAttemptStatus: snapshot.activeAttempt?.status,
      shouldReleaseInventory: true,
      outboxEvents: [
        {
          eventType: WOMPI_OUTBOX_EVENTS.ORDER_STATUS_CHANGED,
          emitOnlyAfterCommit: true,
          idempotencyKey: buildWompiOutboxIdempotencyKey(
            WOMPI_OUTBOX_EVENTS.ORDER_STATUS_CHANGED,
            snapshot.orderId,
            `${snapshot.orderStatus}->${OrderStatus.CANCELLED}`,
          ),
          payload: {
            orderId: snapshot.orderId,
            orderNumber: snapshot.orderNumber,
            previousStatus: snapshot.orderStatus,
            newStatus: OrderStatus.CANCELLED,
            customerId: snapshot.customerId ?? null,
            reason,
            occurredAt: now.toISOString(),
          },
        },
      ],
    };
  }

  /**
   * Evalúa cierre de intento por rechazo, expiración o desactivación verificada.
   * Permite cancelar orden/liberar stock únicamente tras cierre terminal no cobrado.
   */
  public evaluateWompiRejectionOrExpiration(
    snapshot: WompiOrderPaymentSnapshot,
    terminalAttemptStatus:
      | PaymentAttemptStatus.FAILED
      | PaymentAttemptStatus.EXPIRED
      | PaymentAttemptStatus.DISABLED,
    cancelOrder: boolean,
    now: Date = new Date(),
  ): WompiCancellationDecision {
    this.assertWompiOrder(snapshot);

    if (snapshot.paymentStatus === PaymentStatus.APPROVED) {
      throw new WompiDomainException(
        WompiDomainErrorCode.ORDER_CANCELLATION_BLOCKED_BY_PAYMENT,
        'El pago ya está APPROVED; no puede cerrarse como fallido o expirado.',
      );
    }

    if (snapshot.activeAttempt) {
      try {
        assertValidPaymentAttemptTransition(
          snapshot.activeAttempt.status,
          terminalAttemptStatus,
        );
      } catch {
        throw new WompiDomainException(
          WompiDomainErrorCode.INVALID_PAYMENT_STATE_TRANSITION,
          `Transición no válida del intento desde ${snapshot.activeAttempt.status} hacia ${terminalAttemptStatus}.`,
        );
      }
    }

    if (!cancelOrder) {
      return {
        allowed: true,
        nextOrderStatus: snapshot.orderStatus,
        nextPaymentStatus: PaymentStatus.PENDING,
        nextAttemptStatus: terminalAttemptStatus,
        shouldReleaseInventory: false,
        outboxEvents: [],
      };
    }

    if (snapshot.orderStatus !== OrderStatus.NEW) {
      throw new WompiDomainException(
        WompiDomainErrorCode.INVALID_PAYMENT_STATE_TRANSITION,
        `Solo se permite cancelar por falta de pago órdenes en estado NEW (actual: ${snapshot.orderStatus}).`,
      );
    }

    return {
      allowed: true,
      nextOrderStatus: OrderStatus.CANCELLED,
      nextPaymentStatus: PaymentStatus.CANCELLED,
      nextAttemptStatus: terminalAttemptStatus,
      shouldReleaseInventory: true,
      outboxEvents: [
        {
          eventType: WOMPI_OUTBOX_EVENTS.ORDER_STATUS_CHANGED,
          emitOnlyAfterCommit: true,
          idempotencyKey: buildWompiOutboxIdempotencyKey(
            WOMPI_OUTBOX_EVENTS.ORDER_STATUS_CHANGED,
            snapshot.orderId,
            `${snapshot.orderStatus}->${OrderStatus.CANCELLED}`,
          ),
          payload: {
            orderId: snapshot.orderId,
            orderNumber: snapshot.orderNumber,
            previousStatus: snapshot.orderStatus,
            newStatus: OrderStatus.CANCELLED,
            customerId: snapshot.customerId ?? null,
            reason: `Intento Wompi cerrado como ${terminalAttemptStatus}`,
            occurredAt: now.toISOString(),
          },
        },
      ],
    };
  }

  private assertWompiOrder(snapshot: WompiOrderPaymentSnapshot): void {
    if (snapshot.paymentMethod !== PaymentMethod.WOMPI) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_METHOD_NOT_ALLOWED,
        'La máquina de estados Wompi solo aplica a pagos con método WOMPI sin alterar órdenes históricas CARD/PAY_AT_STORE.',
      );
    }
  }

  private assertValidVerifiedEvidence(
    snapshot: WompiOrderPaymentSnapshot,
    evidence: VerifiedWompiPaymentEvidence,
  ): void {
    if (evidence.provider !== PaymentProvider.WOMPI) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        'Proveedor inválido en evidencia bancaria.',
      );
    }

    if (
      !evidence.transactionId?.trim() ||
      !evidence.authorizationCode?.trim() ||
      !(evidence.verifiedAt instanceof Date) ||
      Number.isNaN(evidence.verifiedAt.getTime())
    ) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        'Evidencia bancaria incompleta: requiere transactionId, authorizationCode y verifiedAt.',
      );
    }

    if (evidence.currency !== 'USD' || snapshot.currency !== 'USD') {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        'La moneda verificada debe ser estrictamente USD.',
      );
    }

    if (evidence.verifiedAmountCents !== snapshot.expectedAmountCents) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        'El monto verificado en Wompi no coincide con el monto exacto de la orden.',
      );
    }

    if (evidence.isProduction !== snapshot.isProduction) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        'El ambiente de la evidencia bancaria no coincide con el ambiente configurado de la orden.',
      );
    }

    if (snapshot.activeAttempt) {
      if (
        snapshot.activeAttempt.externalLinkId &&
        evidence.externalLinkId &&
        snapshot.activeAttempt.externalLinkId !== evidence.externalLinkId
      ) {
        throw new WompiDomainException(
          WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
          'El enlace de la evidencia bancaria no corresponde al intento asociado.',
        );
      }
      if (
        snapshot.activeAttempt.merchantReference &&
        evidence.merchantReference &&
        snapshot.activeAttempt.merchantReference !== evidence.merchantReference
      ) {
        throw new WompiDomainException(
          WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
          'La referencia comercial de la evidencia no corresponde al intento asociado.',
        );
      }
    }
  }
}
