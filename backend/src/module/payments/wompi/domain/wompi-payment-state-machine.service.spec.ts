import { Test } from '@nestjs/testing';
import { OrderStatus } from '../../../orders/enums/order-status.enum';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentMethod } from '../../enums/payment-method.enum';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import {
  WompiDomainErrorCode,
  WompiDomainException,
} from './wompi-domain-errors';
import {
  PaymentIncidentStatus,
  PaymentIncidentType,
  PaymentTransitionOrigin,
  VerifiedWompiPaymentEvidence,
  WompiOrderPaymentSnapshot,
} from './wompi-domain.contracts';
import { WOMPI_OUTBOX_EVENTS } from './wompi-outbox-events.constants';
import { WompiPaymentStateMachineService } from './wompi-payment-state-machine.service';

describe('WompiPaymentStateMachineService (BE-WOMPI-10)', () => {
  let service: WompiPaymentStateMachineService;

  const baseSnapshot = (
    overrides: Partial<WompiOrderPaymentSnapshot> = {},
  ): WompiOrderPaymentSnapshot => ({
    orderId: 'order-1',
    orderNumber: 'ORD00001',
    orderStatus: OrderStatus.NEW,
    paymentId: 'pay-1',
    paymentMethod: PaymentMethod.WOMPI,
    paymentStatus: PaymentStatus.PENDING,
    expectedAmountCents: 4550,
    currency: 'USD',
    isProduction: false,
    hasAvailableStock: true,
    confirmedTransactionId: null,
    reservationConsumedAt: null,
    customerId: 'cust-1',
    activeAttempt: {
      id: 'att-1',
      status: PaymentAttemptStatus.ACTIVE,
      externalLinkId: '900123',
      merchantReference: 'ORD00001-1',
      expiresAt: new Date('2026-12-15T20:00:00Z'),
    },
    ...overrides,
  });

  const baseEvidence = (
    overrides: Partial<VerifiedWompiPaymentEvidence> = {},
  ): VerifiedWompiPaymentEvidence => ({
    source: PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
    provider: PaymentProvider.WOMPI,
    transactionId: 'tx-wompi-001',
    authorizationCode: 'AUTH001',
    verifiedAmountCents: 4550,
    currency: 'USD',
    isProduction: false,
    externalLinkId: '900123',
    merchantReference: 'ORD00001-1',
    verifiedAt: new Date('2026-12-15T18:30:00Z'),
    ...overrides,
  });

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [WompiPaymentStateMachineService],
    }).compile();
    service = moduleRef.get(WompiPaymentStateMachineService);
  });

  it('inicia checkout WOMPI estrictamente en (NEW, PENDING, CREATING) y prohíbe APPROVED o CARD al crearse', () => {
    const ok = service.evaluateWompiCheckoutInitialization({
      paymentMethod: PaymentMethod.WOMPI,
      wompiEnabled: true,
    });
    expect(ok).toEqual({
      orderStatus: OrderStatus.NEW,
      paymentStatus: PaymentStatus.PENDING,
      attemptStatus: PaymentAttemptStatus.CREATING,
    });

    // Prohíbe aprobar durante creación
    expect(() =>
      service.evaluateWompiCheckoutInitialization({
        paymentMethod: PaymentMethod.WOMPI,
        wompiEnabled: true,
        requestedPaymentStatus: PaymentStatus.APPROVED,
      }),
    ).toThrow(WompiDomainException);

    // Prohíbe CARD incluso con wompiEnabled=false
    for (const enabled of [true, false]) {
      try {
        service.evaluateWompiCheckoutInitialization({
          paymentMethod: PaymentMethod.CARD,
          wompiEnabled: enabled,
        });
        fail('Debió lanzar excepción');
      } catch (err) {
        expect(err).toBeInstanceOf(WompiDomainException);
        expect((err as WompiDomainException).code).toBe(
          enabled
            ? WompiDomainErrorCode.PAYMENT_METHOD_NOT_ALLOWED
            : WompiDomainErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
        );
      }
    }
  });

  it('lleva timeout externo a Attempt=UNKNOWN y Payment=PENDING sin liberar stock ni marcar FAILED', () => {
    const decision = service.evaluateExternalAmbiguousOutcome(
      baseSnapshot({
        activeAttempt: {
          id: 'att-1',
          status: PaymentAttemptStatus.CREATING,
          expiresAt: new Date('2026-12-15T20:00:00Z'),
        },
      }),
    );

    expect(decision).toEqual({
      nextAttemptStatus: PaymentAttemptStatus.UNKNOWN,
      nextPaymentStatus: PaymentStatus.PENDING,
      nextOrderStatus: OrderStatus.NEW,
      shouldReleaseInventory: false,
      outboxEvents: [],
    });
  });

  it('rechaza aprobación desde redirect navegador, checkout, simulación o admin manual sin evidencia bancaria', () => {
    const forbiddenOrigins = [
      PaymentTransitionOrigin.BROWSER_REDIRECT,
      PaymentTransitionOrigin.CHECKOUT_CREATION,
      PaymentTransitionOrigin.CARD_SIMULATION,
      PaymentTransitionOrigin.ADMIN_MANUAL,
    ];

    for (const origin of forbiddenOrigins) {
      try {
        service.evaluateVerifiedApproval(
          baseSnapshot(),
          origin,
          baseEvidence(),
        );
        fail(`Debió rechazar origen ${origin}`);
      } catch (err) {
        expect(err).toBeInstanceOf(WompiDomainException);
        expect((err as WompiDomainException).code).toBe(
          WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        );
      }
    }

    // Rechaza si falta evidencia o si el monto difiere por 1 centavo
    expect(() =>
      service.evaluateVerifiedApproval(
        baseSnapshot(),
        PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
        null,
      ),
    ).toThrow(WompiDomainException);

    expect(() =>
      service.evaluateVerifiedApproval(
        baseSnapshot(),
        PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
        baseEvidence({ verifiedAmountCents: 4551 }),
      ),
    ).toThrow(WompiDomainException);

    // Acepta solo evidencia verificada API coincidente
    const approved = service.evaluateVerifiedApproval(
      baseSnapshot(),
      PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API,
      baseEvidence({
        source: PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API,
      }),
    );
    expect(approved.outcome).toBe('APPROVED');
    expect(approved.nextOrderStatus).toBe(OrderStatus.PENDING);
    expect(approved.nextPaymentStatus).toBe(PaymentStatus.APPROVED);
    expect(approved.nextAttemptStatus).toBe(PaymentAttemptStatus.APPROVED);
    expect(approved.shouldConsumeInventoryReservation).toBe(true);
    expect(approved.outboxEvents.map((e) => e.eventType)).toEqual([
      WOMPI_OUTBOX_EVENTS.ORDER_STATUS_CHANGED,
      WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_APPROVED,
    ]);
    expect(approved.outboxEvents.every((e) => e.emitOnlyAfterCommit)).toBe(
      true,
    );
  });

  it('bloquea cancelación cuando el pago está APPROVED o el intento está CREATING/UNKNOWN', () => {
    for (const blockedSnapshot of [
      baseSnapshot({ paymentStatus: PaymentStatus.APPROVED }),
      baseSnapshot({
        activeAttempt: {
          id: 'att-1',
          status: PaymentAttemptStatus.CREATING,
          expiresAt: new Date('2026-12-15T20:00:00Z'),
        },
      }),
      baseSnapshot({
        activeAttempt: {
          id: 'att-1',
          status: PaymentAttemptStatus.UNKNOWN,
          expiresAt: new Date('2026-12-15T20:00:00Z'),
        },
      }),
    ]) {
      try {
        service.evaluateOrderCancellation(blockedSnapshot);
        fail('Debió bloquear cancelación');
      } catch (err) {
        expect(err).toBeInstanceOf(WompiDomainException);
        expect((err as WompiDomainException).code).toBe(
          WompiDomainErrorCode.ORDER_CANCELLATION_BLOCKED_BY_PAYMENT,
        );
      }
    }

    // Permite cancelar solo cuando el intento ya cerró como EXPIRED/FAILED no cobrado
    const allowed = service.evaluateOrderCancellation(
      baseSnapshot({
        activeAttempt: {
          id: 'att-1',
          status: PaymentAttemptStatus.EXPIRED,
          expiresAt: new Date('2026-12-15T18:00:00Z'),
        },
      }),
    );
    expect(allowed.allowed).toBe(true);
    expect(allowed.nextOrderStatus).toBe(OrderStatus.CANCELLED);
    expect(allowed.nextPaymentStatus).toBe(PaymentStatus.CANCELLED);
    expect(allowed.shouldReleaseInventory).toBe(true);
  });

  it('registra incidencia auditable ante pago tardío sobre orden cancelada o sin existencias sin confirmar el pedido', () => {
    const cancelledLate = service.evaluateVerifiedApproval(
      baseSnapshot({
        orderStatus: OrderStatus.CANCELLED,
        paymentStatus: PaymentStatus.CANCELLED,
        hasAvailableStock: false,
        activeAttempt: {
          id: 'att-1',
          status: PaymentAttemptStatus.EXPIRED,
          externalLinkId: '900123',
          merchantReference: 'ORD00001-1',
          expiresAt: new Date('2026-12-15T18:00:00Z'),
        },
      }),
      PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
      baseEvidence(),
    );

    expect(cancelledLate.outcome).toBe('LATE_INCIDENT');
    expect(cancelledLate.nextOrderStatus).toBe(OrderStatus.CANCELLED);
    expect(cancelledLate.shouldConsumeInventoryReservation).toBe(false);
    expect(cancelledLate.shouldCreateReceiptPending).toBe(true);
    expect(cancelledLate.incident).toMatchObject({
      incidentType: PaymentIncidentType.LATE_PAYMENT_AFTER_CANCELLATION,
      status: PaymentIncidentStatus.OPEN,
      transactionId: 'tx-wompi-001',
      authorizationCode: 'AUTH001',
      amountCents: 4550,
      confirmOrderAllowed: false,
      automaticRefundAllowed: false,
    });
    expect(cancelledLate.outboxEvents[0].eventType).toBe(
      WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_LATE_INCIDENT,
    );

    // Orden NEW pero sin existencias -> LATE_PAYMENT_WITHOUT_STOCK sin confirmar
    const noStockLate = service.evaluateVerifiedApproval(
      baseSnapshot({ hasAvailableStock: false }),
      PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
      baseEvidence(),
    );
    expect(noStockLate.outcome).toBe('LATE_INCIDENT');
    expect(noStockLate.nextOrderStatus).toBe(OrderStatus.NEW);
    expect(noStockLate.incident?.incidentType).toBe(
      PaymentIncidentType.LATE_PAYMENT_WITHOUT_STOCK,
    );
  });

  it('garantiza invariantes de único pago confirmado y único consumo de reserva', () => {
    // Mismo transactionId sobre pago ya APPROVED -> NOOP idempotente
    const noop = service.evaluateVerifiedApproval(
      baseSnapshot({
        orderStatus: OrderStatus.PENDING,
        paymentStatus: PaymentStatus.APPROVED,
        confirmedTransactionId: 'tx-wompi-001',
        reservationConsumedAt: new Date('2026-12-15T18:30:00Z'),
        activeAttempt: {
          id: 'att-1',
          status: PaymentAttemptStatus.APPROVED,
          externalLinkId: '900123',
          merchantReference: 'ORD00001-1',
          expiresAt: new Date('2026-12-15T20:00:00Z'),
        },
      }),
      PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
      baseEvidence({ transactionId: 'tx-wompi-001' }),
    );
    expect(noop.outcome).toBe('IDEMPOTENT_NOOP');
    expect(noop.shouldConsumeInventoryReservation).toBe(false);
    expect(noop.outboxEvents).toHaveLength(0);

    // Distinto transactionId sobre pago ya APPROVED -> conflicto crítico
    try {
      service.evaluateVerifiedApproval(
        baseSnapshot({
          orderStatus: OrderStatus.PENDING,
          paymentStatus: PaymentStatus.APPROVED,
          confirmedTransactionId: 'tx-wompi-001',
        }),
        PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
        baseEvidence({ transactionId: 'tx-wompi-999-DIFFERENT' }),
      );
      fail('Debió detectar conflicto');
    } catch (err) {
      expect(err).toBeInstanceOf(WompiDomainException);
      expect((err as WompiDomainException).code).toBe(
        WompiDomainErrorCode.PAYMENT_INCIDENT_CONFLICT,
      );
    }

    // Segundo consumo de reserva bloqueado
    try {
      service.evaluateVerifiedApproval(
        baseSnapshot({
          reservationConsumedAt: new Date('2026-12-15T18:20:00Z'),
        }),
        PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
        baseEvidence(),
      );
      fail('Debió bloquear doble consumo de reserva');
    } catch (err) {
      expect(err).toBeInstanceOf(WompiDomainException);
      expect((err as WompiDomainException).code).toBe(
        WompiDomainErrorCode.RESERVATION_ALREADY_CONSUMED,
      );
    }
  });
});
