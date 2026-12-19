import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentAttemptRepository } from '../../repositories/payment-attempt.repository';
import { Order } from '../../../orders/entities/order.entity';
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

export interface ReconciliationCycleResult {
  readonly skippedDueToLock: boolean;
  readonly evaluatedCount: number;
  readonly recoveredApprovedCount: number;
  readonly confirmedDeclinedCount: number;
  readonly keptPendingCount: number;
  readonly expiredCount: number;
  readonly rateLimitedCount: number;
  readonly prolongedUnknownAlerts: number;
}

const RECONCILIATION_ADVISORY_LOCK_KEY = 84729103;
const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_POLL_INTERVAL_MS = 60_000;
const BASE_BACKOFF_MS = 30_000;
const MAX_BACKOFF_MS = 900_000;

/**
 * Scheduler periódico de conciliación Wompi (`BE-WOMPI-27`):
 * - Selecciona intentos pendientes con `findPendingReconciliationBatch`.
 * - Adquiere exclusión mutua (`pg_try_advisory_lock`) para evitar colisiones entre instancias.
 * - Recupera aprobaciones perdidas vía `GET /EnlacePago/{id}` + `GET /TransaccionCompra/{id}`
 *   y finaliza con `PaymentFinalizationPort` (`BE-WOMPI-25`).
 * - Distingue rechazo bancario confirmado de enlace sin actividad y respeta `Retry-After` en 429/5xx.
 */
@Injectable()
export class WompiReconciliationSchedulerService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(
    WompiReconciliationSchedulerService.name,
  );
  private timer: NodeJS.Timeout | null = null;
  private isLocalRunning = false;

  constructor(
    private readonly attemptRepository: PaymentAttemptRepository,
    private readonly wompiHttp: WompiHttpClient,
    private readonly transactionVerifier: WompiTransactionVerificationService,
    private readonly wompiConfig: WompiConfigService,
    private readonly dataSource: DataSource,
    @Optional()
    @Inject(PAYMENT_FINALIZATION_PORT)
    private readonly finalizationPort?: PaymentFinalizationPort,
  ) {}

  onApplicationBootstrap(): void {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.DISABLE_WOMPI_RECONCILIATION_SCHEDULER === 'true' ||
      !this.wompiConfig.isEnabled()
    ) {
      return;
    }

    const intervalMs =
      Number(process.env.WOMPI_RECONCILE_INTERVAL_MS) ||
      DEFAULT_POLL_INTERVAL_MS;

    this.timer = setInterval(() => {
      this.runReconciliationCycle().catch((err: any) => {
        this.logger.error(
          `[BE-WOMPI-27] Error en ciclo de conciliación: ${sanitizeWompiLogString(err?.message || 'Error')}`,
        );
      });
    }, intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async runReconciliationCycle(options?: {
    batchSize?: number;
    maxPages?: number;
    now?: Date;
  }): Promise<ReconciliationCycleResult> {
    const now = options?.now ?? new Date();
    const batchSize = options?.batchSize ?? DEFAULT_BATCH_SIZE;
    const maxPages = options?.maxPages ?? 5;

    if (this.isLocalRunning) {
      return {
        skippedDueToLock: true,
        evaluatedCount: 0,
        recoveredApprovedCount: 0,
        confirmedDeclinedCount: 0,
        keptPendingCount: 0,
        expiredCount: 0,
        rateLimitedCount: 0,
        prolongedUnknownAlerts: 0,
      };
    }

    const lockAcquired = await this.tryAcquireAdvisoryLock();
    if (!lockAcquired) {
      return {
        skippedDueToLock: true,
        evaluatedCount: 0,
        recoveredApprovedCount: 0,
        confirmedDeclinedCount: 0,
        keptPendingCount: 0,
        expiredCount: 0,
        rateLimitedCount: 0,
        prolongedUnknownAlerts: 0,
      };
    }

    this.isLocalRunning = true;
    let evaluatedCount = 0;
    let recoveredApprovedCount = 0;
    let confirmedDeclinedCount = 0;
    let keptPendingCount = 0;
    let expiredCount = 0;
    let rateLimitedCount = 0;
    let prolongedUnknownAlerts = 0;

    try {
      const seenAttemptIds = new Set<string>();

      for (let page = 0; page < maxPages; page++) {
        const batch =
          await this.attemptRepository.findPendingReconciliationBatch(
            now,
            batchSize,
          );
        const freshBatch = batch.filter((a) => !seenAttemptIds.has(a.id));
        if (freshBatch.length === 0) {
          break;
        }

        for (const attempt of freshBatch) {
          seenAttemptIds.add(attempt.id);
          evaluatedCount++;

          const outcome = await this.reconcileSingleAttempt(attempt, now);
          if (outcome === 'RECOVERED_APPROVED') recoveredApprovedCount++;
          else if (outcome === 'CONFIRMED_DECLINED') confirmedDeclinedCount++;
          else if (outcome === 'EXPIRED') expiredCount++;
          else if (outcome === 'RATE_LIMITED') rateLimitedCount++;
          else if (outcome === 'PROLONGED_UNKNOWN') {
            prolongedUnknownAlerts++;
            keptPendingCount++;
          } else {
            keptPendingCount++;
          }
        }

        if (batch.length < batchSize) {
          break;
        }
      }

      return {
        skippedDueToLock: false,
        evaluatedCount,
        recoveredApprovedCount,
        confirmedDeclinedCount,
        keptPendingCount,
        expiredCount,
        rateLimitedCount,
        prolongedUnknownAlerts,
      };
    } finally {
      this.isLocalRunning = false;
      await this.releaseAdvisoryLock();
    }
  }

  private async reconcileSingleAttempt(
    attempt: PaymentAttempt,
    now: Date,
  ): Promise<
    | 'RECOVERED_APPROVED'
    | 'CONFIRMED_DECLINED'
    | 'KEPT_PENDING'
    | 'EXPIRED'
    | 'RATE_LIMITED'
    | 'PROLONGED_UNKNOWN'
  > {
    const marginMs =
      (this.wompiConfig.getTimings().reconciliationMarginMinutes ?? 5) *
      60 *
      1000;

    try {
      let candidateTransactionId = attempt.transactionId?.trim() || null;

      // Caso A: intento UNKNOWN sin externalLinkId -> buscar por filtro oficial identificadorEnlaceComercio
      if (!candidateTransactionId && !attempt.externalLinkId) {
        const resolved = await this.lookupLinkByMerchantReference(
          attempt.merchantReference,
        );
        if (resolved.ambiguous) {
          this.logger.error(
            `[BE-WOMPI-27][ALERT_AMBIGUOUS_LINK] Múltiples enlaces encontrados para ref=${attempt.merchantReference}; requiere revisión manual.`,
          );
          await this.scheduleNextAttempt(
            attempt,
            now,
            'Asociación ambigua en Wompi',
          );
          return 'PROLONGED_UNKNOWN';
        }
        if (resolved.linkId) {
          attempt = await this.attemptRepository.transitionStatus(attempt.id, {
            toStatus: PaymentAttemptStatus.ACTIVE,
            externalLinkId: resolved.linkId,
            paymentUrl: resolved.urlEnlace ?? undefined,
            expectedEnvironment: attempt.environment,
          });
        }
      }

      // Caso B: consultar GET /EnlacePago/{id} si conocemos externalLinkId y no tenemos transactionId
      if (!candidateTransactionId && attempt.externalLinkId) {
        const linkDetails: any = await this.wompiHttp.getEnlacePago(
          attempt.externalLinkId,
        );
        candidateTransactionId = this.extractTransactionIdFromLink(linkDetails);
      }

      // Caso C: si hay transactionId candidato, verificar con BE-WOMPI-24 y finalizar con BE-WOMPI-25
      if (candidateTransactionId) {
        const payment = await this.dataSource.manager.findOne(Payment, {
          where: { id: attempt.paymentId },
        });
        const order = payment
          ? await this.dataSource.manager.findOne(Order, {
              where: { id: payment.orderId },
            })
          : null;

        if (payment && order) {
          const verification = await this.transactionVerifier.verifyTransaction(
            {
              transactionId: candidateTransactionId,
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
            },
          );

          if (
            verification.approved &&
            verification.evidence &&
            this.finalizationPort
          ) {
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
            return 'RECOVERED_APPROVED';
          }

          if (
            !verification.approved &&
            (verification.status === 'DECLINED' ||
              verification.status === 'VOIDED' ||
              verification.status === 'ERROR')
          ) {
            await this.attemptRepository.transitionStatus(attempt.id, {
              toStatus: PaymentAttemptStatus.FAILED,
              transactionId: verification.transactionId,
              failureReason:
                verification.failureReason ||
                `Rechazo bancario confirmado (${verification.status})`,
              expectedEnvironment: attempt.environment,
            });
            return 'CONFIRMED_DECLINED';
          }
        }
      }

      // Sin actividad confirmada todavía: verificar si UNKNOWN lleva tiempo prolongado
      const ageMs =
        now.getTime() - new Date(attempt.createdAt ?? now).getTime();
      if (
        attempt.status === PaymentAttemptStatus.UNKNOWN &&
        ageMs >= marginMs
      ) {
        this.logger.warn(
          `[BE-WOMPI-27][ALERT_PROLONGED_UNKNOWN] Intento UNKNOWN prolongado attemptId=${attempt.id} ref=${attempt.merchantReference}`,
        );
        await this.scheduleNextAttempt(
          attempt,
          now,
          'UNKNOWN prolongado pendiente',
        );
        return 'PROLONGED_UNKNOWN';
      }

      // Expirar solo si el enlace ACTIVE ya venció más allá del margen de conciliación y no hubo cobro
      if (
        attempt.status === PaymentAttemptStatus.ACTIVE &&
        attempt.expiresAt &&
        now.getTime() > new Date(attempt.expiresAt).getTime() + marginMs
      ) {
        await this.attemptRepository.transitionStatus(attempt.id, {
          toStatus: PaymentAttemptStatus.EXPIRED,
          failureReason:
            'Enlace expirado sin transacción confirmada tras margen de conciliación',
          expectedEnvironment: attempt.environment,
        });
        return 'EXPIRED';
      }

      // Mantener vigente (nunca marcar FAILED por ausencia de webhook/actividad)
      await this.scheduleNextAttempt(attempt, now);
      return 'KEPT_PENDING';
    } catch (error: any) {
      if (
        error instanceof WompiApiError &&
        (error.code === WompiApiErrorCode.WOMPI_RATE_LIMITED ||
          error.code === WompiApiErrorCode.WOMPI_SERVER_ERROR ||
          error.code === WompiApiErrorCode.WOMPI_TIMEOUT ||
          error.code === WompiApiErrorCode.WOMPI_TRANSPORT_ERROR)
      ) {
        await this.scheduleNextAttempt(
          attempt,
          now,
          error.message,
          error.retryAfterMs,
        );
        return 'RATE_LIMITED';
      }

      await this.scheduleNextAttempt(
        attempt,
        now,
        sanitizeWompiLogString(error?.message || 'Error en conciliación'),
      );
      return 'KEPT_PENDING';
    }
  }

  private async lookupLinkByMerchantReference(
    merchantReference: string,
  ): Promise<{
    linkId: string | null;
    urlEnlace: string | null;
    ambiguous: boolean;
  }> {
    const encoded = encodeURIComponent(merchantReference.trim());
    const raw = await this.wompiHttp.requestJson<unknown>(
      'GET',
      `/EnlacePago?identificadorEnlaceComercio=${encoded}`,
    );

    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object' && Array.isArray((raw as any).items)
        ? (raw as any).items
        : raw && typeof raw === 'object' && (raw as any).idEnlace
          ? [raw]
          : [];

    const exactMatches = list.filter(
      (item: any) =>
        item &&
        typeof item === 'object' &&
        String(item.identificadorEnlaceComercio ?? '').trim() ===
          merchantReference.trim(),
    );

    if (exactMatches.length > 1) {
      return { linkId: null, urlEnlace: null, ambiguous: true };
    }
    if (exactMatches.length === 1) {
      const match = exactMatches[0];
      return {
        linkId: match.idEnlace ? String(match.idEnlace) : null,
        urlEnlace: typeof match.urlEnlace === 'string' ? match.urlEnlace : null,
        ambiguous: false,
      };
    }
    return { linkId: null, urlEnlace: null, ambiguous: false };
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
      const approvedOrLatest =
        linkDetails.transacciones.find((t: any) => t?.esAprobada === true) ??
        linkDetails.transacciones[linkDetails.transacciones.length - 1];
      if (typeof approvedOrLatest?.idTransaccion === 'string') {
        return approvedOrLatest.idTransaccion.trim();
      }
    }
    return null;
  }

  private async scheduleNextAttempt(
    attempt: PaymentAttempt,
    now: Date,
    reason?: string,
    retryAfterMs?: number,
  ): Promise<void> {
    const nextCount = (attempt.reconcileAttempts ?? 0) + 1;
    const expDelay = Math.min(
      MAX_BACKOFF_MS,
      BASE_BACKOFF_MS * Math.pow(2, Math.min(nextCount - 1, 5)),
    );
    const delayMs = Math.max(expDelay, retryAfterMs ?? 0);
    const nextReconcileAt = new Date(now.getTime() + delayMs);

    await this.attemptRepository.scheduleReconciliationRetry(attempt.id, {
      reconcileAttempts: nextCount,
      nextReconcileAt,
      ...(reason ? { failureReason: sanitizeWompiLogString(reason) } : {}),
      expectedEnvironment: attempt.environment,
    });
  }

  private async tryAcquireAdvisoryLock(): Promise<boolean> {
    if (typeof this.dataSource?.query !== 'function') {
      return true;
    }
    try {
      const rows = await this.dataSource.query(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [RECONCILIATION_ADVISORY_LOCK_KEY],
      );
      if (
        Array.isArray(rows) &&
        rows[0] &&
        typeof rows[0].locked === 'boolean'
      ) {
        return rows[0].locked;
      }
      return true;
    } catch {
      return true;
    }
  }

  private async releaseAdvisoryLock(): Promise<void> {
    if (typeof this.dataSource?.query !== 'function') {
      return;
    }
    try {
      await this.dataSource.query('SELECT pg_advisory_unlock($1)', [
        RECONCILIATION_ADVISORY_LOCK_KEY,
      ]);
    } catch {
      // Ignorar si la conexión ya cerró
    }
  }
}
