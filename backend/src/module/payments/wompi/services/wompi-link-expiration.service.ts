import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import * as crypto from 'crypto';
import { DataSource } from 'typeorm';
import { Order } from '../../../orders/entities/order.entity';
import { OrderStatus } from '../../../orders/enums/order-status.enum';
import { OrderInventoryCoordinatorService } from '../../../orders/services/order-inventory-coordinator.service';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { PaymentAttemptRepository } from '../../repositories/payment-attempt.repository';
import { WompiConfigService } from '../config/wompi-config.service';
import { PaymentTransitionOrigin } from '../domain/wompi-domain.contracts';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { WompiHttpClient } from '../http/wompi-http.client';
import { sanitizeWompiLogString } from '../http/wompi-log-sanitizer.util';
import {
  PAYMENT_FINALIZATION_PORT,
  type PaymentFinalizationPort,
} from '../interfaces/payment-finalization.port';
import { WompiTransactionVerificationService } from './wompi-transaction-verification.service';

export const WOMPI_EXPIRATION_CLOCK = 'WOMPI_EXPIRATION_CLOCK';

export interface WompiExpirationClock {
  now(): Date;
}

const DEFAULT_EXPIRATION_CLOCK: WompiExpirationClock = {
  now: () => new Date(),
};

export interface ExpireOrDeactivateAttemptResult {
  readonly attemptId: string;
  readonly outcome:
    | 'EXPIRED'
    | 'DISABLED'
    | 'RECOVERED_APPROVED'
    | 'LATE_PAYMENT_INCIDENT'
    | 'UNCERTAIN_TRANSPORT_ERROR'
    | 'NOT_EXPIRED_YET'
    | 'ALREADY_TERMINAL';
  readonly reservationsReleased: boolean;
}

/**
 * Servicio de vencimiento, cancelación y desactivación segura de enlaces Wompi (`BE-WOMPI-28`).
 *
 * Garantías:
 * - Usa timestamps UTC y reloj inyectable (`WOMPI_EXPIRATION_CLOCK`).
 * - Concilia obligatoriamente el estado externo (`GET /EnlacePago/{id}` y `GET /TransaccionCompra/{id}`)
 *   antes de expirar o cancelar; si existe cobro aprobado, finaliza mediante `BE-WOMPI-25`.
 * - Desactiva programáticamente en Wompi (`PUT /EnlacePago/{id}/desactivar`) y verifica carrera post-desactivación.
 * - Ante fallo de transporte transitorio mantiene `UNKNOWN` sin liberar reservas ni marcar `EXPIRED`/`DISABLED`.
 * - Libera reservas solo con evidencia de ausencia de cobro (`releaseOrderReservations`).
 */
@Injectable()
export class WompiLinkExpirationService {
  private readonly logger = new Logger(WompiLinkExpirationService.name);
  private readonly clock: WompiExpirationClock;

  constructor(
    private readonly attemptRepository: PaymentAttemptRepository,
    private readonly wompiHttp: WompiHttpClient,
    private readonly transactionVerifier: WompiTransactionVerificationService,
    private readonly wompiConfig: WompiConfigService,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly inventoryCoordinator?: OrderInventoryCoordinatorService,
    @Optional()
    @Inject(PAYMENT_FINALIZATION_PORT)
    private readonly finalizationPort?: PaymentFinalizationPort,
    @Optional()
    @Inject(WOMPI_EXPIRATION_CLOCK)
    clock?: WompiExpirationClock,
  ) {
    this.clock = clock ?? DEFAULT_EXPIRATION_CLOCK;
  }

  public async expireOrDeactivateAttempt(
    attemptId: string,
    options: {
      targetStatus:
        | PaymentAttemptStatus.EXPIRED
        | PaymentAttemptStatus.DISABLED;
      now?: Date;
      reason?: string;
      correlationId?: string;
    },
  ): Promise<ExpireOrDeactivateAttemptResult> {
    const utcNow = options.now ?? this.clock.now();
    const correlationId = options.correlationId ?? crypto.randomUUID();

    const attempt = await this.dataSource.manager.findOne(PaymentAttempt, {
      where: { id: attemptId },
    });
    if (!attempt) {
      return {
        attemptId,
        outcome: 'ALREADY_TERMINAL',
        reservationsReleased: false,
      };
    }

    if (
      attempt.status === PaymentAttemptStatus.APPROVED ||
      attempt.status === PaymentAttemptStatus.EXPIRED ||
      attempt.status === PaymentAttemptStatus.DISABLED ||
      attempt.status === PaymentAttemptStatus.FAILED
    ) {
      return {
        attemptId,
        outcome: 'ALREADY_TERMINAL',
        reservationsReleased: false,
      };
    }

    if (
      options.targetStatus === PaymentAttemptStatus.EXPIRED &&
      attempt.expiresAt &&
      attempt.expiresAt.getTime() > utcNow.getTime()
    ) {
      return {
        attemptId,
        outcome: 'NOT_EXPIRED_YET',
        reservationsReleased: false,
      };
    }

    const payment = await this.dataSource.manager.findOne(Payment, {
      where: { id: attempt.paymentId },
    });
    const order = payment
      ? await this.dataSource.manager.findOne(Order, {
          where: { id: payment.orderId },
        })
      : null;

    if (!payment || !order) {
      return {
        attemptId,
        outcome: 'ALREADY_TERMINAL',
        reservationsReleased: false,
      };
    }

    if (payment.status === PaymentStatus.APPROVED) {
      return {
        attemptId,
        outcome: 'ALREADY_TERMINAL',
        reservationsReleased: false,
      };
    }

    try {
      // 1. Conciliación previa obligatoria antes de expirar/cancelar
      const preCheckOutcome = await this.reconcileAndFinalizeIfPaid(
        attempt,
        payment,
        order,
        correlationId,
      );
      if (preCheckOutcome) {
        return preCheckOutcome;
      }

      // 2. Desactivación programática en Wompi (PUT /EnlacePago/{id}/desactivar)
      if (attempt.externalLinkId) {
        const disableRes = await this.wompiHttp.disableEnlacePago(
          attempt.externalLinkId,
        );
        if (!disableRes.desactivado && disableRes.estaActivo === true) {
          throw new WompiApiError(
            WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
            'Wompi confirmó que el enlace sigue activo tras PUT /desactivar.',
            { retryable: true, ambiguous: true },
          );
        }

        // 3. Verificación anti-carrera posterior a la desactivación
        const postDisableOutcome = await this.reconcileAndFinalizeIfPaid(
          attempt,
          payment,
          order,
          correlationId,
        );
        if (postDisableOutcome) {
          return postDisableOutcome;
        }
      }

      // 4. Evidencia suficiente de ausencia de cobro -> marcar EXPIRED/DISABLED y liberar reservas
      await this.attemptRepository.transitionStatus(attempt.id, {
        toStatus: options.targetStatus,
        failureReason: sanitizeWompiLogString(
          options.reason ||
            (options.targetStatus === PaymentAttemptStatus.EXPIRED
              ? 'Enlace expirado en UTC sin cobro confirmado'
              : 'Enlace desactivado por cancelación sin cobro confirmado'),
        ),
        expectedEnvironment: attempt.environment,
      });

      let reservationsReleased = false;
      if (this.inventoryCoordinator) {
        const releaseRes =
          await this.inventoryCoordinator.releaseOrderReservations(
            order.id,
            undefined,
            correlationId,
          );
        reservationsReleased = releaseRes.releasedCount > 0;
      }

      return {
        attemptId: attempt.id,
        outcome:
          options.targetStatus === PaymentAttemptStatus.EXPIRED
            ? 'EXPIRED'
            : 'DISABLED',
        reservationsReleased,
      };
    } catch (error: any) {
      if (this.isTransientOrAmbiguousError(error)) {
        const safeReason = sanitizeWompiLogString(
          error?.message ||
            'Error de transporte al conciliar/desactivar enlace',
        );
        this.logger.warn(
          `[BE-WOMPI-28] Fallo transitorio/ambiguo al desactivar ref=${attempt.merchantReference}; manteniendo UNKNOWN sin liberar reservas: ${safeReason}`,
        );

        if (attempt.status !== PaymentAttemptStatus.UNKNOWN) {
          await this.attemptRepository.transitionStatus(attempt.id, {
            toStatus: PaymentAttemptStatus.UNKNOWN,
            failureReason: safeReason,
            nextReconcileAt: new Date(utcNow.getTime() + 60_000),
            expectedEnvironment: attempt.environment,
          });
        }

        return {
          attemptId: attempt.id,
          outcome: 'UNCERTAIN_TRANSPORT_ERROR',
          reservationsReleased: false,
        };
      }

      throw error;
    }
  }

  private async reconcileAndFinalizeIfPaid(
    attempt: PaymentAttempt,
    payment: Payment,
    order: Order,
    correlationId: string,
  ): Promise<ExpireOrDeactivateAttemptResult | null> {
    let candidateTxId = attempt.transactionId?.trim() || null;

    if (!candidateTxId && attempt.externalLinkId) {
      const linkDetails: any = await this.wompiHttp.getEnlacePago(
        attempt.externalLinkId,
      );
      candidateTxId = this.extractTransactionIdFromLink(linkDetails);
    }

    if (!candidateTxId) {
      return null;
    }

    const verification = await this.transactionVerifier.verifyTransaction({
      transactionId: candidateTxId,
      source: PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API,
      order: { id: order.id, totalAmount: order.totalAmount },
      payment: {
        id: payment.id,
        amount: payment.amount,
        currency: payment.currency,
      },
      paymentAttempt: {
        id: attempt.id,
        externalLinkId: attempt.externalLinkId,
        merchantReference: attempt.merchantReference,
      },
    });

    if (!verification.approved || !verification.evidence) {
      return null;
    }

    if (order.status === OrderStatus.CANCELLED && this.inventoryCoordinator) {
      await this.inventoryCoordinator.handleLateWompiApproval(order.id, {
        paymentId: payment.id,
        paymentAttemptId: attempt.id,
        transactionId: verification.transactionId,
        authorizationCode: verification.authorizationCode || 'UNKNOWN',
        amountCents: verification.verifiedAmountCents,
        correlationId,
      });

      return {
        attemptId: attempt.id,
        outcome: 'LATE_PAYMENT_INCIDENT',
        reservationsReleased: false,
      };
    }

    if (this.finalizationPort) {
      await this.finalizationPort.finalizeFromGatewayNotification({
        orderId: order.id,
        linkId: attempt.externalLinkId,
        transactionId: verification.transactionId,
        gatewayStatus: 'APPROVED',
        amount: (verification.verifiedAmountCents / 100).toFixed(2),
        currency: 'USD',
        authorizationCode: verification.authorizationCode,
        processedAt: verification.issuedAt,
      });
    }

    return {
      attemptId: attempt.id,
      outcome: 'RECOVERED_APPROVED',
      reservationsReleased: false,
    };
  }

  private extractTransactionIdFromLink(linkDetails: any): string | null {
    if (!linkDetails || typeof linkDetails !== 'object') {
      return null;
    }
    if (
      typeof linkDetails.idTransaccion === 'string' &&
      linkDetails.idTransaccion.trim()
    ) {
      return linkDetails.idTransaccion.trim();
    }
    if (
      linkDetails.transaccion &&
      typeof linkDetails.transaccion.idTransaccion === 'string' &&
      linkDetails.transaccion.idTransaccion.trim()
    ) {
      return linkDetails.transaccion.idTransaccion.trim();
    }
    if (
      Array.isArray(linkDetails.transacciones) &&
      linkDetails.transacciones.length > 0
    ) {
      const approved =
        linkDetails.transacciones.find((t: any) => t?.esAprobada === true) ??
        linkDetails.transacciones[linkDetails.transacciones.length - 1];
      if (typeof approved?.idTransaccion === 'string') {
        return approved.idTransaccion.trim();
      }
    }
    return null;
  }

  private isTransientOrAmbiguousError(error: unknown): boolean {
    if (error instanceof WompiApiError) {
      return (
        error.ambiguous ||
        error.retryable ||
        error.code === WompiApiErrorCode.WOMPI_TIMEOUT ||
        error.code === WompiApiErrorCode.WOMPI_TRANSPORT_ERROR ||
        error.code === WompiApiErrorCode.WOMPI_SERVER_ERROR ||
        error.code === WompiApiErrorCode.WOMPI_RATE_LIMITED
      );
    }
    return false;
  }
}
