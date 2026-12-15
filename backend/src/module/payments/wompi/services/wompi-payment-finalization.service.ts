import { Injectable, Optional } from '@nestjs/common';
import * as crypto from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { InventoryReservation } from '../../../inventory/entities/inventory-reservation.entity';
import { ReservationStatus } from '../../../inventory/enums/reservation-status.enum';
import { Order } from '../../../orders/entities/order.entity';
import { OrderStatus } from '../../../orders/enums/order-status.enum';
import { OrderInventoryCoordinatorService } from '../../../orders/services/order-inventory-coordinator.service';
import { OrderOutboxService } from '../../../orders/services/order-outbox.service';
import { OrderStateTransitionService } from '../../../orders/services/order-state-transition.service';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentMethod } from '../../enums/payment-method.enum';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { PaymentAttemptRepository } from '../../repositories/payment-attempt.repository';
import { WompiConfigService } from '../config/wompi-config.service';
import {
  WompiDomainErrorCode,
  WompiDomainException,
} from '../domain/wompi-domain-errors';
import {
  PaymentTransitionOrigin,
  VerifiedWompiPaymentEvidence,
} from '../domain/wompi-domain.contracts';
import { WOMPI_OUTBOX_EVENTS } from '../domain/wompi-outbox-events.constants';
import { WompiPaymentStateMachineService } from '../domain/wompi-payment-state-machine.service';
import {
  FinalizePaymentFromGatewayInput,
  FinalizePaymentResult,
  PaymentFinalizationPort,
} from '../interfaces/payment-finalization.port';
import { WompiTransactionVerificationService } from './wompi-transaction-verification.service';

export interface FinalizeVerifiedWompiPaymentInput {
  readonly orderId: string;
  readonly paymentId: string;
  readonly paymentAttemptId: string;
  readonly evidence: VerifiedWompiPaymentEvidence;
  readonly correlationId?: string;
}

/**
 * Servicio finalizador único e idempotente (`BE-WOMPI-25`).
 * Invocado exclusivamente por el procesador de webhook (BE-WOMPI-23) o el conciliador
 * periódico (BE-WOMPI-27) tras verificación bancaria autoritativa (BE-WOMPI-24).
 */
@Injectable()
export class WompiPaymentFinalizationService implements PaymentFinalizationPort {
  constructor(
    private readonly dataSource: DataSource,
    private readonly stateMachine: WompiPaymentStateMachineService,
    private readonly paymentAttemptRepository: PaymentAttemptRepository,
    private readonly transactionVerifier: WompiTransactionVerificationService,
    private readonly wompiConfig: WompiConfigService,
    private readonly inventoryCoordinator: OrderInventoryCoordinatorService,
    private readonly stateTransitionService: OrderStateTransitionService,
    @Optional()
    private readonly outboxService?: OrderOutboxService,
  ) {}

  public async finalizeFromGatewayNotification(
    input: FinalizePaymentFromGatewayInput,
  ): Promise<FinalizePaymentResult> {
    const attempt =
      (input.linkId
        ? await this.paymentAttemptRepository.findByExternalLinkId(
            PaymentProvider.WOMPI,
            String(input.linkId),
          )
        : null) ??
      (await this.paymentAttemptRepository.findByTransactionId(
        PaymentProvider.WOMPI,
        input.transactionId,
      ));

    if (!attempt) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        'No se encontró PaymentAttempt para finalizar desde notificación Wompi.',
      );
    }

    const payment = await this.dataSource.manager.findOne(Payment, {
      where: { id: attempt.paymentId },
    });
    if (!payment) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        'No se encontró Payment asociado al PaymentAttempt.',
      );
    }

    const order = await this.dataSource.manager.findOne(Order, {
      where: { id: payment.orderId },
    });
    if (!order) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        'No se encontró Order asociada al Payment.',
      );
    }

    const verification = await this.transactionVerifier.verifyTransaction({
      transactionId: input.transactionId,
      source: PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
      order: { id: order.id, totalAmount: order.totalAmount },
      payment: { id: payment.id, amount: payment.amount, currency: payment.currency },
      paymentAttempt: {
        id: attempt.id,
        externalLinkId: attempt.externalLinkId,
        merchantReference: attempt.merchantReference,
      },
    });

    if (!verification.approved || !verification.evidence) {
      return {
        orderId: order.id,
        paymentId: payment.id,
        paymentStatus: payment.status,
        alreadyFinalized: false,
        stockCommitted: false,
        metricsCounted: false,
        correlationId: crypto.randomUUID(),
      };
    }

    return this.finalizeVerifiedPayment({
      orderId: order.id,
      paymentId: payment.id,
      paymentAttemptId: attempt.id,
      evidence: verification.evidence,
    });
  }

  public async reconcilePendingAttempt(
    paymentId: string,
  ): Promise<FinalizePaymentResult> {
    const attempt =
      await this.paymentAttemptRepository.findActiveChargeableByPaymentId(
        paymentId,
      );
    if (!attempt || !attempt.transactionId) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        'No existe intento conciliable con transactionId para verificar.',
      );
    }

    const payment = await this.dataSource.manager.findOne(Payment, {
      where: { id: paymentId },
    });
    if (!payment) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        `Pago ${paymentId} no encontrado para conciliación.`,
      );
    }

    const order = await this.dataSource.manager.findOne(Order, {
      where: { id: payment.orderId },
    });
    if (!order) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        `Orden ${payment.orderId} no encontrada para conciliación.`,
      );
    }

    const verification = await this.transactionVerifier.verifyTransaction({
      transactionId: attempt.transactionId,
      source: PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API,
      order: { id: order.id, totalAmount: order.totalAmount },
      payment: { id: payment.id, amount: payment.amount, currency: payment.currency },
      paymentAttempt: {
        id: attempt.id,
        externalLinkId: attempt.externalLinkId,
        merchantReference: attempt.merchantReference,
      },
    });

    if (!verification.approved || !verification.evidence) {
      return {
        orderId: order.id,
        paymentId: payment.id,
        paymentStatus: payment.status,
        alreadyFinalized: false,
        stockCommitted: false,
        metricsCounted: false,
        correlationId: crypto.randomUUID(),
      };
    }

    return this.finalizeVerifiedPayment({
      orderId: order.id,
      paymentId: payment.id,
      paymentAttemptId: attempt.id,
      evidence: verification.evidence,
    });
  }

  public async finalizeVerifiedPayment(
    input: FinalizeVerifiedWompiPaymentInput,
  ): Promise<FinalizePaymentResult> {
    const { orderId, paymentId, paymentAttemptId, evidence } = input;
    const correlationId = input.correlationId ?? crypto.randomUUID();

    if (
      evidence.source !== PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API &&
      evidence.source !== PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API
    ) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        `Origen de finalización no autorizado (${evidence.source}). Prohibido finalizar desde redirect o navegador.`,
      );
    }

    return this.dataSource.transaction(async (tx: EntityManager) => {
      // 1. Bloqueos pesimistas deterministas: Order -> Payment -> PaymentAttempt
      const order = await tx.findOne(Order, {
        where: { id: orderId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) {
        throw new WompiDomainException(
          WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
          `Orden ${orderId} no encontrada para finalización.`,
        );
      }

      const payment = await tx.findOne(Payment, {
        where: { id: paymentId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!payment || payment.orderId !== order.id) {
        throw new WompiDomainException(
          WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
          'El pago no corresponde a la orden especificada.',
        );
      }

      const attempt = await tx.findOne(PaymentAttempt, {
        where: { id: paymentAttemptId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!attempt || attempt.paymentId !== payment.id) {
        throw new WompiDomainException(
          WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
          'El PaymentAttempt no pertenece al pago de la orden.',
        );
      }

      // 2. Revalidar importe exacto en centavos dentro de la transacción
      const orderCents = Math.round(Number(order.totalAmount) * 100);
      const paymentCents = Math.round(Number(payment.amount) * 100);
      if (
        evidence.verifiedAmountCents !== orderCents ||
        evidence.verifiedAmountCents !== paymentCents
      ) {
        throw new WompiDomainException(
          WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
          'Discrepancia de monto al revalidar dentro de la transacción de finalización.',
        );
      }

      const reservations = await tx.find(InventoryReservation, {
        where: { orderId: order.id },
      });
      const hasActiveReservation =
        Array.isArray(reservations) &&
        reservations.some((r) => r.status === ReservationStatus.ACTIVE);
      const alreadyConsumed =
        Array.isArray(reservations) &&
        reservations.length > 0 &&
        reservations.every((r) => r.status === ReservationStatus.CONSUMED);

      const snapshot = {
        orderId: order.id,
        orderNumber: order.orderNumber,
        orderStatus: order.status,
        paymentId: payment.id,
        paymentMethod: payment.paymentMethod ?? PaymentMethod.WOMPI,
        paymentStatus: payment.status,
        expectedAmountCents: orderCents,
        currency: 'USD' as const,
        isProduction: this.wompiConfig.getExpectedEstaProductivo(),
        confirmedTransactionId: payment.transactionId ?? null,
        hasAvailableStock: hasActiveReservation || alreadyConsumed,
        customerMetricsCounted: Boolean(order.customerMetricsCountedAt),
        activeAttempt: {
          id: attempt.id,
          status: attempt.status,
          externalLinkId: attempt.externalLinkId ?? null,
          merchantReference: attempt.merchantReference,
          environment: attempt.environment,
          transactionId: attempt.transactionId ?? null,
          expiresAt: attempt.expiresAt ?? new Date(Date.now() + 15 * 60 * 1000),
        },
      };

      const decision = this.stateMachine.evaluateVerifiedApproval(
        snapshot,
        evidence.source,
        evidence,
        alreadyConsumed,
      );

      // 3. Caso idempotente: ya aprobado con el mismo transactionId
      if (decision.outcome === 'IDEMPOTENT_NOOP') {
        return {
          orderId: order.id,
          paymentId: payment.id,
          paymentStatus: PaymentStatus.APPROVED,
          alreadyFinalized: true,
          stockCommitted: false,
          metricsCounted: false,
          correlationId,
        };
      }

      // 4. Anomalía: orden cancelada o reservas ausentes/expiradas -> incidencia sin sobreventa
      if (decision.outcome === 'LATE_INCIDENT') {
        await this.inventoryCoordinator.handleLateWompiApproval(
          order.id,
          {
            paymentId: payment.id,
            paymentAttemptId: attempt.id,
            transactionId: evidence.transactionId,
            authorizationCode: evidence.authorizationCode,
            amountCents: evidence.verifiedAmountCents,
            correlationId,
          },
          tx,
        );

        if (attempt.status !== PaymentAttemptStatus.APPROVED) {
          attempt.status = PaymentAttemptStatus.APPROVED;
          attempt.transactionId = evidence.transactionId;
          attempt.authorizationCode = evidence.authorizationCode;
          attempt.confirmedAt = attempt.confirmedAt ?? evidence.verifiedAt;
          await tx.save(PaymentAttempt, attempt);
        }

        return {
          orderId: order.id,
          paymentId: payment.id,
          paymentStatus: PaymentStatus.APPROVED,
          alreadyFinalized: false,
          stockCommitted: false,
          metricsCounted: false,
          correlationId,
        };
      }

      // 5. Aprobación confirmada: actualizar Payment y PaymentAttempt una sola vez
      payment.status = PaymentStatus.APPROVED;
      payment.transactionId = evidence.transactionId;
      payment.externalReference = evidence.authorizationCode;
      await tx.save(Payment, payment);

      attempt.status = PaymentAttemptStatus.APPROVED;
      attempt.transactionId = evidence.transactionId;
      attempt.authorizationCode = evidence.authorizationCode;
      attempt.confirmedAt = evidence.verifiedAt;
      await tx.save(PaymentAttempt, attempt);

      // 6. Consumir reservas activas en la misma transacción
      await this.inventoryCoordinator.consumeOrderReservations(
        order.id,
        tx,
        correlationId,
      );

      // 7. Transicionar estado de Order respetando modalidad (HOME_DELIVERY vs PICKUP)
      if (order.status === OrderStatus.NEW) {
        await this.stateTransitionService.processOrderStateTransition(
          order,
          {
            status: decision.nextOrderStatus,
            notes: `Pago WOMPI verificado (tx=${evidence.transactionId}, auth=${evidence.authorizationCode})`,
          },
          { roles: [{ name: 'ADMIN' }] },
          tx,
        );
      }

      // 8. Emitir evento Outbox dentro de la misma transacción (si falla, rollback completo)
      if (this.outboxService) {
        await this.outboxService.enqueue(tx, {
          aggregateId: order.id,
          eventType: WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_APPROVED,
          correlationId,
          payload: {
            eventId: crypto.randomUUID(),
            orderId: order.id,
            paymentId: payment.id,
            paymentAttemptId: attempt.id,
            transactionId: evidence.transactionId,
            authorizationCode: evidence.authorizationCode,
            amountCents: evidence.verifiedAmountCents,
            currency: 'USD',
            customerId: order.customerId ?? null,
            verifiedAt: evidence.verifiedAt.toISOString(),
          },
        });
      }

      return {
        orderId: order.id,
        paymentId: payment.id,
        paymentStatus: PaymentStatus.APPROVED,
        alreadyFinalized: false,
        stockCommitted: true,
        metricsCounted: false,
        correlationId,
      };
    });
  }
}
