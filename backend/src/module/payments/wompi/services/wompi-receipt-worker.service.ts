import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { OrderOutbox } from '../../../orders/entities/order-outbox.entity';
import { OrderOutboxService } from '../../../orders/services/order-outbox.service';
import { PaymentReceipt } from '../../entities/payment-receipt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentReceiptStatus } from '../../enums/payment-receipt-status.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import {
  PaymentReceiptConflictError,
  PaymentReceiptNotFoundError,
} from '../domain/payment-receipt-metadata.validator';
import {
  WompiDomainErrorCode,
  WompiDomainException,
} from '../domain/wompi-domain-errors';
import {
  PaymentWompiApprovedOutboxPayload,
  WOMPI_OUTBOX_EVENTS,
} from '../domain/wompi-outbox-events.constants';
import { sanitizeWompiLogString } from '../http/wompi-log-sanitizer.util';
import { PaymentReceiptRepository } from '../../repositories/payment-receipt.repository';
import { WompiReceiptRetrievalService } from './wompi-receipt-retrieval.service';
import { WompiReceiptStorageService } from './wompi-receipt-storage.service';

export interface ProcessReceiptResult {
  readonly receiptId: string;
  readonly status: PaymentReceiptStatus;
  readonly skippedDueToLease: boolean;
  readonly storageKey?: string | null;
}

export interface ReceiptRecoveryBatchResult {
  readonly evaluatedCount: number;
  readonly readyCount: number;
  readonly scheduledRetryCount: number;
  readonly exhaustedCount: number;
  readonly skippedDueToLeaseCount: number;
}

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_BASE_BACKOFF_MS = 15_000;
const DEFAULT_MAX_BACKOFF_MS = 900_000;
const DEFAULT_POLL_INTERVAL_MS = 60_000;

/**
 * Worker durable y consumidor Outbox de comprobantes Wompi (`BE-WOMPI-33`).
 *
 * Garantías:
 * - Solo procesa tras aprobación bancaria verificada (`PaymentStatus.APPROVED`).
 * - Crea `PaymentReceipt` (`PENDING`) de forma idempotente por `(provider, transactionId)`.
 * - Adquiere lease por `receiptId` (en memoria + advisory lock PostgreSQL) para evitar
 *   descargas/subidas concurrentes duplicadas.
 * - Aplica backoff exponencial ante `404`/`429`/`5xx`/S3 y marca `FAILED` recuperable
 *   al agotar intentos sin revertir `Order` ni `Payment` (`APPROVED`).
 */
@Injectable()
export class WompiReceiptWorkerService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(WompiReceiptWorkerService.name);
  private readonly activeLocalLeases = new Set<string>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly receiptRepository: PaymentReceiptRepository,
    private readonly receiptRetrieval: WompiReceiptRetrievalService,
    private readonly receiptStorage: WompiReceiptStorageService,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly outboxService?: OrderOutboxService,
  ) {}

  onApplicationBootstrap(): void {
    if (
      this.outboxService &&
      typeof this.outboxService.registerHandler === 'function'
    ) {
      this.outboxService.registerHandler(
        WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_APPROVED,
        async (event: OrderOutbox) => {
          await this.handleApprovedOutboxEvent(
            event.payload as unknown as PaymentWompiApprovedOutboxPayload,
          );
          return true;
        },
      );
    }

    if (
      process.env.NODE_ENV === 'test' ||
      process.env.DISABLE_RECEIPT_WORKER === 'true'
    ) {
      return;
    }

    const intervalMs =
      Number(process.env.WOMPI_RECEIPT_POLL_INTERVAL_MS) ||
      DEFAULT_POLL_INTERVAL_MS;
    this.timer = setInterval(() => {
      this.processPendingRecoveryBatch().catch((err: any) => {
        this.logger.error(
          `[BE-WOMPI-33] Error en ciclo de recuperación de comprobantes: ${sanitizeWompiLogString(err?.message || 'Error')}`,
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

  public async handleApprovedOutboxEvent(
    payload: PaymentWompiApprovedOutboxPayload,
  ): Promise<ProcessReceiptResult> {
    const payment = await this.dataSource.manager.findOne(Payment, {
      where: { id: payload.paymentId },
    });
    if (!payment || payment.status !== PaymentStatus.APPROVED) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        'No se puede generar comprobante para un pago que no está en estado APPROVED.',
      );
    }

    const receipt = await this.ensurePendingReceiptIdempotent(payload);
    return this.processReceiptById(receipt.id);
  }

  public async ensurePendingReceiptIdempotent(
    payload: PaymentWompiApprovedOutboxPayload,
  ): Promise<PaymentReceipt> {
    const existing =
      await this.receiptRepository.findByProviderAndTransactionId(
        PaymentProvider.WOMPI,
        payload.transactionId,
      );
    if (existing) {
      return existing;
    }

    try {
      return await this.receiptRepository.createPendingReceipt({
        provider: PaymentProvider.WOMPI,
        paymentId: payload.paymentId,
        orderId: payload.orderId,
        paymentAttemptId: payload.paymentAttemptId ?? null,
        transactionId: payload.transactionId,
        amount: (Number(payload.amountCents) / 100).toFixed(2),
        currency: 'USD',
        authorizationCode: payload.authorizationCode ?? null,
        issuedAt: payload.verifiedAt ? new Date(payload.verifiedAt) : null,
      });
    } catch (error) {
      if (error instanceof PaymentReceiptConflictError) {
        const raced =
          await this.receiptRepository.findByProviderAndTransactionId(
            PaymentProvider.WOMPI,
            payload.transactionId,
          );
        if (raced) return raced;
      }
      throw error;
    }
  }

  public async reprocessReceiptForAdmin(
    receiptId: string,
  ): Promise<ProcessReceiptResult> {
    const receipt = await this.receiptRepository.findById(receiptId);
    if (!receipt) {
      throw new PaymentReceiptNotFoundError(
        `Comprobante con ID ${receiptId} no encontrado.`,
      );
    }
    if (receipt.status === PaymentReceiptStatus.READY) {
      return {
        receiptId: receipt.id,
        status: PaymentReceiptStatus.READY,
        skippedDueToLease: false,
        storageKey: receipt.storageKey ?? null,
      };
    }

    return this.processReceiptById(receipt.id);
  }

  public async processPendingRecoveryBatch(options?: {
    batchSize?: number;
    maxAttempts?: number;
    baseBackoffMs?: number;
    now?: Date;
  }): Promise<ReceiptRecoveryBatchResult> {
    const now = options?.now ?? new Date();
    const batch = await this.receiptRepository.findPendingRecoveryBatch(
      now,
      options?.batchSize ?? 50,
    );

    let readyCount = 0;
    let scheduledRetryCount = 0;
    let exhaustedCount = 0;
    let skippedDueToLeaseCount = 0;

    for (const receipt of batch) {
      const res = await this.processReceiptById(receipt.id, {
        maxAttempts: options?.maxAttempts,
        baseBackoffMs: options?.baseBackoffMs,
        now,
      });
      if (res.skippedDueToLease) {
        skippedDueToLeaseCount++;
      } else if (res.status === PaymentReceiptStatus.READY) {
        readyCount++;
      } else {
        const updated = await this.receiptRepository.findById(receipt.id);
        if (updated && updated.nextAttemptAt === null) {
          exhaustedCount++;
        } else {
          scheduledRetryCount++;
        }
      }
    }

    return {
      evaluatedCount: batch.length,
      readyCount,
      scheduledRetryCount,
      exhaustedCount,
      skippedDueToLeaseCount,
    };
  }

  public async processReceiptById(
    receiptId: string,
    options?: {
      maxAttempts?: number;
      baseBackoffMs?: number;
      now?: Date;
    },
  ): Promise<ProcessReceiptResult> {
    if (this.activeLocalLeases.has(receiptId)) {
      return {
        receiptId,
        status: PaymentReceiptStatus.PENDING,
        skippedDueToLease: true,
      };
    }

    const dbLeaseAcquired = await this.tryAcquireReceiptAdvisoryLock(receiptId);
    if (!dbLeaseAcquired) {
      return {
        receiptId,
        status: PaymentReceiptStatus.PENDING,
        skippedDueToLease: true,
      };
    }

    this.activeLocalLeases.add(receiptId);
    const now = options?.now ?? new Date();
    const maxAttempts = options?.maxAttempts ?? this.resolveMaxAttempts();
    const baseBackoffMs = options?.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;

    try {
      const receipt = await this.receiptRepository.findById(receiptId);
      if (!receipt) {
        throw new PaymentReceiptNotFoundError(
          `Comprobante con ID ${receiptId} no encontrado.`,
        );
      }

      if (receipt.status === PaymentReceiptStatus.READY) {
        return {
          receiptId: receipt.id,
          status: PaymentReceiptStatus.READY,
          skippedDueToLease: false,
          storageKey: receipt.storageKey ?? null,
        };
      }

      const retrieved = await this.receiptRetrieval.fetchVerifiedReceipt(
        receipt.transactionId,
      );

      const stored = await this.receiptStorage.storeAndPersistReceipt({
        receiptId: receipt.id,
        transactionId: receipt.transactionId,
        provider: receipt.provider,
        buffer: retrieved.file.content,
        contentType: retrieved.metadata.mimeType,
        authorizationCode: retrieved.metadata.authorizationCode,
        issuedAt: retrieved.metadata.issuedAt ?? receipt.issuedAt ?? now,
      });

      return {
        receiptId: receipt.id,
        status: PaymentReceiptStatus.READY,
        skippedDueToLease: false,
        storageKey: stored.storageKey,
      };
    } catch (error: any) {
      const receipt = await this.receiptRepository.findById(receiptId);
      if (!receipt || receipt.status === PaymentReceiptStatus.READY) {
        throw error;
      }

      const nextCount = (receipt.attemptCount ?? 0) + 1;
      const safeError = sanitizeWompiLogString(
        error?.message || 'Error recuperando comprobante Wompi',
      );

      if (nextCount >= maxAttempts) {
        this.logger.error(
          `[BE-WOMPI-33][ALERT_RECEIPT_EXHAUSTED] Agotados ${maxAttempts} intentos para receiptId=${receipt.id} tx=${receipt.transactionId}; Payment/Order permanecen APPROVED. error=${safeError}`,
        );
        await this.receiptRepository.markFailed(receipt.id, {
          errorMessage: safeError,
          nextAttemptAt: null,
        });
      } else {
        const delayMs = Math.min(
          DEFAULT_MAX_BACKOFF_MS,
          baseBackoffMs * Math.pow(2, nextCount - 1),
        );
        await this.receiptRepository.markFailed(receipt.id, {
          errorMessage: safeError,
          nextAttemptAt: new Date(now.getTime() + delayMs),
        });
      }

      return {
        receiptId: receipt.id,
        status: PaymentReceiptStatus.FAILED,
        skippedDueToLease: false,
      };
    } finally {
      this.activeLocalLeases.delete(receiptId);
      await this.releaseReceiptAdvisoryLock(receiptId);
    }
  }

  private resolveMaxAttempts(): number {
    const raw = Number(process.env.WOMPI_RECEIPT_MAX_ATTEMPTS);
    if (Number.isInteger(raw) && raw >= 1 && raw <= 20) {
      return raw;
    }
    return DEFAULT_MAX_ATTEMPTS;
  }

  private hashLockKey(receiptId: string): number {
    let hash = 0;
    for (let i = 0; i < receiptId.length; i++) {
      hash = (hash * 31 + receiptId.charCodeAt(i)) | 0;
    }
    return Math.abs(hash) || 1;
  }

  private async tryAcquireReceiptAdvisoryLock(
    receiptId: string,
  ): Promise<boolean> {
    if (typeof this.dataSource?.query !== 'function') {
      return true;
    }
    try {
      const rows = await this.dataSource.query(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [this.hashLockKey(receiptId)],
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

  private async releaseReceiptAdvisoryLock(receiptId: string): Promise<void> {
    if (typeof this.dataSource?.query !== 'function') {
      return;
    }
    try {
      await this.dataSource.query('SELECT pg_advisory_unlock($1)', [
        this.hashLockKey(receiptId),
      ]);
    } catch {
      // Ignorar al cerrar conexión
    }
  }
}
