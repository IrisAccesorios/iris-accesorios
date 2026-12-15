import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { PaymentAttempt } from '../entities/payment-attempt.entity';
import { PaymentWebhookEvent } from '../entities/payment-webhook-event.entity';
import { Payment } from '../entities/payment.entity';
import { PaymentProvider } from '../enums/payment-provider.enum';
import { PaymentWebhookEventStatus } from '../enums/payment-webhook-event-status.enum';
import { sanitizeWompiLogString } from '../wompi/http/wompi-log-sanitizer.util';
import { computeWompiWebhookDeduplicationKey } from '../wompi/webhook/wompi-webhook-dedup.util';
import {
  extractWompiWebhookCorrelationMeta,
  sanitizeWompiWebhookPayload,
} from '../wompi/webhook/wompi-webhook-payload-sanitizer.util';

export enum PaymentWebhookDomainErrorCode {
  VALIDATION_ERROR = 'PAYMENT_WEBHOOK_VALIDATION_ERROR',
  NOT_FOUND = 'PAYMENT_WEBHOOK_NOT_FOUND',
  INVALID_STATE = 'PAYMENT_WEBHOOK_INVALID_STATE',
  LEASE_OWNERSHIP_ERROR = 'PAYMENT_WEBHOOK_LEASE_ERROR',
}

export class PaymentWebhookDomainError extends Error {
  constructor(
    public readonly code: PaymentWebhookDomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class PaymentWebhookValidationError extends PaymentWebhookDomainError {
  constructor(message: string) {
    super(PaymentWebhookDomainErrorCode.VALIDATION_ERROR, message);
  }
}

export class PaymentWebhookNotFoundError extends PaymentWebhookDomainError {
  constructor(message: string) {
    super(PaymentWebhookDomainErrorCode.NOT_FOUND, message);
  }
}

export class PaymentWebhookStateError extends PaymentWebhookDomainError {
  constructor(message: string) {
    super(PaymentWebhookDomainErrorCode.INVALID_STATE, message);
  }
}

export class PaymentWebhookLeaseError extends PaymentWebhookDomainError {
  constructor(message: string) {
    super(PaymentWebhookDomainErrorCode.LEASE_OWNERSHIP_ERROR, message);
  }
}

export interface RecordInboundWebhookEventInput {
  readonly provider?: PaymentProvider;
  readonly payload: unknown;
  readonly rawBody?: Buffer | string | null;
  readonly deduplicationKey?: string;
  readonly orderId?: string | null;
  readonly paymentId?: string | null;
  readonly paymentAttemptId?: string | null;
  readonly correlationId?: string | null;
  readonly receivedAt?: Date;
}

export interface RecordInboundWebhookEventResult {
  readonly status: 'CREATED' | 'DUPLICATE';
  readonly event: PaymentWebhookEvent;
}

export interface WebhookCorrelationLinks {
  readonly orderId?: string | null;
  readonly paymentId?: string | null;
  readonly paymentAttemptId?: string | null;
  readonly correlationId?: string | null;
  readonly transactionId?: string | null;
  readonly merchantReference?: string | null;
  readonly externalLinkId?: string | null;
}

export interface PaymentWebhookAuditTrail {
  readonly orderId: string | null;
  readonly payment: Payment | null;
  readonly attempts: PaymentAttempt[];
  readonly webhookEvents: PaymentWebhookEvent[];
  readonly correlationIds: string[];
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errRec = error as Record<string, unknown>;
  const driverErr =
    errRec.driverError && typeof errRec.driverError === 'object'
      ? (errRec.driverError as Record<string, unknown>)
      : errRec;
  return driverErr.code === '23505' || errRec.code === '23505';
}

function sanitizeLastError(rawError: string): string {
  const sanitized = sanitizeWompiLogString(String(rawError || 'Error')).trim();
  return (sanitized || 'Error recuperable').slice(0, 500);
}

@Injectable()
export class PaymentWebhookEventRepository {
  constructor(
    @InjectRepository(PaymentWebhookEvent)
    private readonly webhookRepo: Repository<PaymentWebhookEvent>,
  ) {}

  private async runInTransaction<T>(
    manager: EntityManager | undefined,
    work: (txManager: EntityManager) => Promise<T>,
  ): Promise<T> {
    if (manager) {
      return work(manager);
    }
    return this.webhookRepo.manager.transaction(work);
  }

  /**
   * Registra de forma durable e idempotente el evento entrante antes de responder 2xx.
   * Si ocurre un error de escritura DB distinto a duplicado, revierte la transacción
   * y propaga la excepción.
   */
  public async recordInboundEvent(
    input: RecordInboundWebhookEventInput,
    manager?: EntityManager,
  ): Promise<RecordInboundWebhookEventResult> {
    const provider = input.provider ?? PaymentProvider.WOMPI;
    const sanitizedPayload = sanitizeWompiWebhookPayload(input.payload);
    const correlationMeta =
      extractWompiWebhookCorrelationMeta(sanitizedPayload);

    const deduplicationKey =
      input.deduplicationKey?.trim() ||
      computeWompiWebhookDeduplicationKey({
        payload: input.payload,
        rawBody: input.rawBody,
      });

    if (!deduplicationKey || deduplicationKey.length > 128) {
      throw new PaymentWebhookValidationError(
        'deduplicationKey debe tener entre 1 y 128 caracteres.',
      );
    }

    const receivedAt = input.receivedAt ?? new Date();
    if (!(receivedAt instanceof Date) || Number.isNaN(receivedAt.getTime())) {
      throw new PaymentWebhookValidationError(
        'receivedAt debe ser una fecha válida.',
      );
    }

    const correlationId = input.correlationId?.trim()
      ? input.correlationId.trim().slice(0, 100)
      : null;

    return this.runInTransaction(manager, async (txManager) => {
      try {
        const insertResult = await txManager
          .createQueryBuilder()
          .insert()
          .into(PaymentWebhookEvent)
          .values({
            provider,
            deduplicationKey,
            status: PaymentWebhookEventStatus.RECEIVED,
            sanitizedPayload,
            transactionId: correlationMeta.transactionId,
            merchantReference: correlationMeta.merchantReference,
            externalLinkId: correlationMeta.externalLinkId,
            orderId: input.orderId ?? null,
            paymentId: input.paymentId ?? null,
            paymentAttemptId: input.paymentAttemptId ?? null,
            correlationId,
            attemptCount: 0,
            receivedAt,
            nextAttemptAt: receivedAt,
            leaseOwner: null,
            leaseExpiresAt: null,
            processedAt: null,
            lastError: null,
          })
          .orIgnore()
          .returning('*')
          .execute();

        const insertedId =
          (insertResult.identifiers?.[0]?.id as string | undefined) ??
          (insertResult.raw?.[0]?.id as string | undefined);

        if (insertedId) {
          const created = await txManager.findOne(PaymentWebhookEvent, {
            where: { id: insertedId },
          });
          if (created) {
            return { status: 'CREATED', event: created };
          }
        }

        const existing = await txManager.findOne(PaymentWebhookEvent, {
          where: { provider, deduplicationKey },
        });
        if (existing) {
          return { status: 'DUPLICATE', event: existing };
        }

        throw new Error(
          'No se pudo confirmar persistencia durable del evento webhook.',
        );
      } catch (error) {
        if (isPgUniqueViolation(error)) {
          const existing = await txManager.findOne(PaymentWebhookEvent, {
            where: { provider, deduplicationKey },
          });
          if (existing) {
            return { status: 'DUPLICATE', event: existing };
          }
        }
        throw error;
      }
    });
  }

  /**
   * Reclama un lote de eventos vencidos (`RECEIVED` / `RETRYABLE`) o con lease
   * expirado (`PROCESSING` y `leaseExpiresAt <= now`) usando `FOR UPDATE SKIP LOCKED`.
   */
  public async claimDueEventsBatch(
    workerId: string,
    batchSize = 20,
    leaseDurationMs = 30_000,
    now = new Date(),
    manager?: EntityManager,
  ): Promise<PaymentWebhookEvent[]> {
    const cleanWorkerId = workerId.trim();
    if (!cleanWorkerId || cleanWorkerId.length > 120) {
      throw new PaymentWebhookValidationError(
        'workerId debe tener entre 1 y 120 caracteres.',
      );
    }

    const safeBatchSize = Math.min(Math.max(Math.trunc(batchSize), 1), 100);
    const safeLeaseMs = Math.min(
      Math.max(Math.trunc(leaseDurationMs), 1000),
      300_000,
    );
    const leaseExpiresAt = new Date(now.getTime() + safeLeaseMs);

    return this.runInTransaction(manager, async (txManager) => {
      const candidates = await txManager
        .createQueryBuilder(PaymentWebhookEvent, 'evt')
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .where(
          '((evt.status IN (:...pollStatuses) AND evt.nextAttemptAt <= :now) OR (evt.status = :processingStatus AND evt.leaseExpiresAt IS NOT NULL AND evt.leaseExpiresAt <= :now))',
          {
            pollStatuses: [
              PaymentWebhookEventStatus.RECEIVED,
              PaymentWebhookEventStatus.RETRYABLE,
            ],
            processingStatus: PaymentWebhookEventStatus.PROCESSING,
            now,
          },
        )
        .orderBy('evt.nextAttemptAt', 'ASC')
        .addOrderBy('evt.receivedAt', 'ASC')
        .take(safeBatchSize)
        .getMany();

      if (candidates.length === 0) {
        return [];
      }

      const claimed: PaymentWebhookEvent[] = [];
      for (const evt of candidates) {
        evt.status = PaymentWebhookEventStatus.PROCESSING;
        evt.leaseOwner = cleanWorkerId;
        evt.leaseExpiresAt = leaseExpiresAt;
        const saved = await txManager.save(PaymentWebhookEvent, evt);
        claimed.push(saved);
      }
      return claimed;
    });
  }

  public async markProcessed(
    eventId: string,
    workerId: string,
    correlationLinks?: WebhookCorrelationLinks,
    now = new Date(),
    manager?: EntityManager,
  ): Promise<PaymentWebhookEvent> {
    const cleanWorkerId = workerId.trim();
    if (!cleanWorkerId) {
      throw new PaymentWebhookValidationError('workerId es obligatorio.');
    }

    return this.runInTransaction(manager, async (txManager) => {
      const evt = await txManager.findOne(PaymentWebhookEvent, {
        where: { id: eventId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!evt) {
        throw new PaymentWebhookNotFoundError(
          `PaymentWebhookEvent con ID ${eventId} no encontrado.`,
        );
      }
      if (evt.status === PaymentWebhookEventStatus.PROCESSED) {
        throw new PaymentWebhookStateError(
          `El evento ${eventId} ya está PROCESSED (terminal) y no puede reprocesarse.`,
        );
      }
      if (evt.status !== PaymentWebhookEventStatus.PROCESSING) {
        throw new PaymentWebhookStateError(
          `Transición inválida a PROCESSED desde estado ${evt.status}.`,
        );
      }
      if (evt.leaseOwner !== cleanWorkerId) {
        throw new PaymentWebhookLeaseError(
          `El worker "${cleanWorkerId}" no posee el lease vigente del evento ${eventId}.`,
        );
      }

      evt.status = PaymentWebhookEventStatus.PROCESSED;
      evt.processedAt = now;
      evt.leaseOwner = null;
      evt.leaseExpiresAt = null;
      evt.lastError = null;

      if (correlationLinks) {
        if (correlationLinks.orderId !== undefined) {
          evt.orderId = correlationLinks.orderId;
        }
        if (correlationLinks.paymentId !== undefined) {
          evt.paymentId = correlationLinks.paymentId;
        }
        if (correlationLinks.paymentAttemptId !== undefined) {
          evt.paymentAttemptId = correlationLinks.paymentAttemptId;
        }
        if (correlationLinks.correlationId !== undefined) {
          evt.correlationId = correlationLinks.correlationId;
        }
        if (correlationLinks.transactionId !== undefined) {
          evt.transactionId = correlationLinks.transactionId;
        }
        if (correlationLinks.merchantReference !== undefined) {
          evt.merchantReference = correlationLinks.merchantReference;
        }
        if (correlationLinks.externalLinkId !== undefined) {
          evt.externalLinkId = correlationLinks.externalLinkId;
        }
      }

      return txManager.save(PaymentWebhookEvent, evt);
    });
  }

  public async markRetryable(
    eventId: string,
    workerId: string,
    nextAttemptAt: Date,
    errorMessage: string,
    manager?: EntityManager,
  ): Promise<PaymentWebhookEvent> {
    const cleanWorkerId = workerId.trim();
    if (!cleanWorkerId) {
      throw new PaymentWebhookValidationError('workerId es obligatorio.');
    }
    if (
      !(nextAttemptAt instanceof Date) ||
      Number.isNaN(nextAttemptAt.getTime())
    ) {
      throw new PaymentWebhookValidationError(
        'nextAttemptAt debe ser una fecha válida.',
      );
    }

    return this.runInTransaction(manager, async (txManager) => {
      const evt = await txManager.findOne(PaymentWebhookEvent, {
        where: { id: eventId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!evt) {
        throw new PaymentWebhookNotFoundError(
          `PaymentWebhookEvent con ID ${eventId} no encontrado.`,
        );
      }
      if (evt.status === PaymentWebhookEventStatus.PROCESSED) {
        throw new PaymentWebhookStateError(
          `El evento ${eventId} ya está PROCESSED (terminal) y no puede pasar a RETRYABLE.`,
        );
      }
      if (evt.status !== PaymentWebhookEventStatus.PROCESSING) {
        throw new PaymentWebhookStateError(
          `Transición inválida a RETRYABLE desde estado ${evt.status}.`,
        );
      }
      if (evt.leaseOwner !== cleanWorkerId) {
        throw new PaymentWebhookLeaseError(
          `El worker "${cleanWorkerId}" no posee el lease vigente del evento ${eventId}.`,
        );
      }

      evt.status = PaymentWebhookEventStatus.RETRYABLE;
      evt.attemptCount = (evt.attemptCount ?? 0) + 1;
      evt.nextAttemptAt = nextAttemptAt;
      evt.leaseOwner = null;
      evt.leaseExpiresAt = null;
      evt.lastError = sanitizeLastError(errorMessage);

      return txManager.save(PaymentWebhookEvent, evt);
    });
  }

  public async findById(
    id: string,
    manager?: EntityManager,
  ): Promise<PaymentWebhookEvent | null> {
    const repo = manager
      ? manager.getRepository(PaymentWebhookEvent)
      : this.webhookRepo;
    return repo.findOne({ where: { id } });
  }

  public async findAuditTrailByOrderId(
    orderId: string,
    manager?: EntityManager,
  ): Promise<PaymentWebhookAuditTrail> {
    const mgr = manager ?? this.webhookRepo.manager;
    const paymentRepo = mgr.getRepository(Payment);
    const attemptRepo = mgr.getRepository(PaymentAttempt);
    const webhookRepo = mgr.getRepository(PaymentWebhookEvent);

    const payment = await paymentRepo.findOne({ where: { orderId } });
    const attempts = payment
      ? await attemptRepo.find({
          where: { paymentId: payment.id },
          order: { attemptNumber: 'ASC' },
        })
      : [];

    const webhookEvents = await webhookRepo.find({
      where: { orderId },
      order: { receivedAt: 'ASC' },
    });

    const correlationIds = Array.from(
      new Set(
        webhookEvents
          .map((e) => e.correlationId)
          .filter((c): c is string => Boolean(c && c.trim())),
      ),
    );

    return {
      orderId,
      payment,
      attempts,
      webhookEvents,
      correlationIds,
    };
  }

  public async findAuditTrailByTransactionId(
    transactionId: string,
    manager?: EntityManager,
  ): Promise<PaymentWebhookAuditTrail> {
    const trimmed = transactionId.trim();
    const mgr = manager ?? this.webhookRepo.manager;
    const webhookRepo = mgr.getRepository(PaymentWebhookEvent);
    const attemptRepo = mgr.getRepository(PaymentAttempt);
    const paymentRepo = mgr.getRepository(Payment);

    const webhookEvents = trimmed
      ? await webhookRepo.find({
          where: { transactionId: trimmed },
          order: { receivedAt: 'ASC' },
        })
      : [];

    const firstLinked = webhookEvents.find(
      (e) => e.paymentId || e.orderId,
    );
    const attempts = trimmed
      ? await attemptRepo.find({
          where: { transactionId: trimmed },
          order: { attemptNumber: 'ASC' },
        })
      : [];

    const resolvedPaymentId =
      firstLinked?.paymentId ?? attempts[0]?.paymentId ?? null;
    const payment = resolvedPaymentId
      ? await paymentRepo.findOne({ where: { id: resolvedPaymentId } })
      : firstLinked?.orderId
        ? await paymentRepo.findOne({ where: { orderId: firstLinked.orderId } })
        : null;

    const orderId = firstLinked?.orderId ?? payment?.orderId ?? null;
    const correlationIds = Array.from(
      new Set(
        webhookEvents
          .map((e) => e.correlationId)
          .filter((c): c is string => Boolean(c && c.trim())),
      ),
    );

    return {
      orderId,
      payment,
      attempts,
      webhookEvents,
      correlationIds,
    };
  }

  public async findAuditTrailByCorrelationId(
    correlationId: string,
    manager?: EntityManager,
  ): Promise<PaymentWebhookAuditTrail> {
    const trimmed = correlationId.trim();
    const mgr = manager ?? this.webhookRepo.manager;
    const webhookRepo = mgr.getRepository(PaymentWebhookEvent);
    const paymentRepo = mgr.getRepository(Payment);
    const attemptRepo = mgr.getRepository(PaymentAttempt);

    const webhookEvents = trimmed
      ? await webhookRepo.find({
          where: { correlationId: trimmed },
          order: { receivedAt: 'ASC' },
        })
      : [];

    const orderId =
      webhookEvents.find((e) => e.orderId)?.orderId ?? null;
    const paymentId =
      webhookEvents.find((e) => e.paymentId)?.paymentId ?? null;

    const payment = paymentId
      ? await paymentRepo.findOne({ where: { id: paymentId } })
      : orderId
        ? await paymentRepo.findOne({ where: { orderId } })
        : null;

    const attempts = payment
      ? await attemptRepo.find({
          where: { paymentId: payment.id },
          order: { attemptNumber: 'ASC' },
        })
      : [];

    return {
      orderId: orderId ?? payment?.orderId ?? null,
      payment,
      attempts,
      webhookEvents,
      correlationIds: trimmed ? [trimmed] : [],
    };
  }

  /**
   * Purga segura por lotes restringida EXCLUSIVAMENTE a eventos `PROCESSED`
   * cuya fecha `processedAt` sea anterior a `cutoffDate`.
   * Mantiene intactos `Order`, `Payment`, `PaymentReceipt` y eventos no procesados.
   */
  public async purgeExpiredProcessedEvents(
    cutoffDate: Date,
    limit = 500,
    manager?: EntityManager,
  ): Promise<number> {
    if (
      !(cutoffDate instanceof Date) ||
      Number.isNaN(cutoffDate.getTime())
    ) {
      throw new PaymentWebhookValidationError(
        'cutoffDate debe ser una fecha válida.',
      );
    }
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 5000);

    return this.runInTransaction(manager, async (txManager) => {
      const rowsToPurge = await txManager
        .createQueryBuilder(PaymentWebhookEvent, 'evt')
        .select('evt.id', 'id')
        .where('evt.status = :status', {
          status: PaymentWebhookEventStatus.PROCESSED,
        })
        .andWhere('evt.processedAt IS NOT NULL')
        .andWhere('evt.processedAt < :cutoffDate', { cutoffDate })
        .orderBy('evt.processedAt', 'ASC')
        .take(safeLimit)
        .getRawMany<{ id: string }>();

      const ids = rowsToPurge
        .map((r) => r.id)
        .filter((id): id is string => Boolean(id));
      if (ids.length === 0) {
        return 0;
      }

      const deleteResult = await txManager.delete(PaymentWebhookEvent, {
        id: In(ids),
        status: PaymentWebhookEventStatus.PROCESSED,
      });
      return deleteResult.affected ?? ids.length;
    });
  }
}
