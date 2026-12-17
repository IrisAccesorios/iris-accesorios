import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { EntityManager, Repository } from 'typeorm';
import { PaymentAttempt } from '../entities/payment-attempt.entity';
import { PaymentWebhookEvent } from '../entities/payment-webhook-event.entity';
import { Payment } from '../entities/payment.entity';
import { PaymentAttemptEnvironment } from '../enums/payment-attempt-environment.enum';
import { PaymentAttemptStatus } from '../enums/payment-attempt-status.enum';
import { PaymentMethod } from '../enums/payment-method.enum';
import { PaymentProvider } from '../enums/payment-provider.enum';
import { PaymentStatus } from '../enums/payment-status.enum';
import { PaymentWebhookEventStatus } from '../enums/payment-webhook-event-status.enum';
import {
  PaymentWebhookEventRepository,
  PaymentWebhookLeaseError,
  PaymentWebhookStateError,
} from './payment-webhook-event.repository';

interface StoreState {
  payments: Map<string, Payment>;
  attempts: Map<string, PaymentAttempt>;
  events: Map<string, PaymentWebhookEvent>;
  lockedEventIds: Set<string>;
  seq: number;
  forceInsertFailure?: Error;
}

function createStore(): StoreState {
  const payment: Payment = {
    id: 'pay-1',
    orderId: 'order-1',
    paymentMethod: PaymentMethod.WOMPI,
    status: PaymentStatus.APPROVED,
    amount: '45.50',
    currency: 'USD',
  } as Payment;

  const attempt: PaymentAttempt = {
    id: 'att-1',
    paymentId: 'pay-1',
    provider: PaymentProvider.WOMPI,
    attemptNumber: 1,
    merchantReference: 'ORD-0001-ATT-1',
    externalLinkId: '900123',
    transactionId: 'tx-wompi-1',
    environment: PaymentAttemptEnvironment.TEST,
    status: PaymentAttemptStatus.APPROVED,
  } as PaymentAttempt;

  return {
    payments: new Map([[payment.id, payment]]),
    attempts: new Map([[attempt.id, attempt]]),
    events: new Map(),
    lockedEventIds: new Set(),
    seq: 1,
  };
}

function cloneEvent(evt: PaymentWebhookEvent): PaymentWebhookEvent {
  return {
    ...evt,
    sanitizedPayload: JSON.parse(JSON.stringify(evt.sanitizedPayload)),
    receivedAt: new Date(evt.receivedAt),
    nextAttemptAt: new Date(evt.nextAttemptAt),
    leaseExpiresAt: evt.leaseExpiresAt ? new Date(evt.leaseExpiresAt) : null,
    processedAt: evt.processedAt ? new Date(evt.processedAt) : null,
    createdAt: new Date(evt.createdAt),
    updatedAt: new Date(evt.updatedAt),
  };
}

function cloneMap(
  source: Map<string, PaymentWebhookEvent>,
): Map<string, PaymentWebhookEvent> {
  const out = new Map<string, PaymentWebhookEvent>();
  for (const [k, v] of source.entries()) {
    out.set(k, cloneEvent(v));
  }
  return out;
}

function createBackedMock(store: StoreState) {
  const matchWhere = (
    evt: PaymentWebhookEvent,
    where: Record<string, unknown>,
  ): boolean => {
    for (const [k, v] of Object.entries(where)) {
      if ((evt as unknown as Record<string, unknown>)[k] !== v) {
        return false;
      }
    }
    return true;
  };

  const makeScopedRepo = (getEvents: () => Map<string, PaymentWebhookEvent>) =>
    ({
      findOne: jest.fn(async (opts: { where: Record<string, unknown> }) => {
        for (const evt of getEvents().values()) {
          if (matchWhere(evt, opts.where)) {
            return cloneEvent(evt);
          }
        }
        return null;
      }),
      find: jest.fn(async (opts: { where: Record<string, unknown> }) => {
        return Array.from(getEvents().values())
          .filter((evt) => matchWhere(evt, opts.where))
          .map(cloneEvent);
      }),
      createQueryBuilder: jest.fn((_entity?: unknown, _alias?: string) => {
        let onLockedMode: string | undefined;
        let queryParams: Record<string, unknown> = {};
        let isPurgeQuery = false;
        let maxTake = 100;

        const qb = {
          setLock: jest.fn().mockReturnThis(),
          setOnLocked: jest.fn((mode: string) => {
            onLockedMode = mode;
            return qb;
          }),
          select: jest.fn(() => {
            isPurgeQuery = true;
            return qb;
          }),
          where: jest.fn((_clause: string, params: Record<string, unknown>) => {
            queryParams = { ...queryParams, ...params };
            return qb;
          }),
          andWhere: jest.fn(
            (_clause: string, params: Record<string, unknown>) => {
              queryParams = { ...queryParams, ...params };
              return qb;
            },
          ),
          orderBy: jest.fn().mockReturnThis(),
          addOrderBy: jest.fn().mockReturnThis(),
          take: jest.fn((limit: number) => {
            maxTake = limit;
            return qb;
          }),
          getMany: jest.fn(async () => {
            const now = queryParams.now as Date;
            const claimed: PaymentWebhookEvent[] = [];
            for (const evt of getEvents().values()) {
              if (
                onLockedMode === 'skip_locked' &&
                store.lockedEventIds.has(evt.id)
              ) {
                continue;
              }
              const isPollDue =
                (evt.status === PaymentWebhookEventStatus.RECEIVED ||
                  evt.status === PaymentWebhookEventStatus.RETRYABLE) &&
                evt.nextAttemptAt.getTime() <= now.getTime();
              const isStaleLease =
                evt.status === PaymentWebhookEventStatus.PROCESSING &&
                evt.leaseExpiresAt !== null &&
                evt.leaseExpiresAt !== undefined &&
                evt.leaseExpiresAt.getTime() <= now.getTime();

              if (isPollDue || isStaleLease) {
                store.lockedEventIds.add(evt.id);
                claimed.push(cloneEvent(evt));
                if (claimed.length >= maxTake) break;
              }
            }
            return claimed;
          }),
          getRawMany: jest.fn(async () => {
            if (!isPurgeQuery) return [];
            const cutoff = queryParams.cutoffDate as Date;
            return Array.from(getEvents().values())
              .filter(
                (evt) =>
                  evt.status === PaymentWebhookEventStatus.PROCESSED &&
                  evt.processedAt &&
                  evt.processedAt.getTime() < cutoff.getTime(),
              )
              .slice(0, maxTake)
              .map((evt) => ({ id: evt.id }));
          }),
        };
        return qb;
      }),
    }) as unknown as Repository<PaymentWebhookEvent>;

  const runTx = async <T>(
    work: (m: EntityManager) => Promise<T>,
  ): Promise<T> => {
    const workingEvents = cloneMap(store.events);
    const workingSeq = { value: store.seq };
    const newlyLocked: string[] = [];

    const scopedRepo = makeScopedRepo(() => workingEvents);
    const origGetMany = (
      scopedRepo.createQueryBuilder() as unknown as { getMany: jest.Mock }
    ).getMany;
    void origGetMany;

    const txManager = {
      findOne: jest.fn(
        async (entity: unknown, opts: { where: Record<string, unknown> }) => {
          if (entity === PaymentWebhookEvent) {
            for (const evt of workingEvents.values()) {
              if (matchWhere(evt, opts.where)) {
                return cloneEvent(evt);
              }
            }
            return null;
          }
          return null;
        },
      ),
      save: jest.fn(async (_entity: unknown, evt: PaymentWebhookEvent) => {
        const now = new Date();
        const saved = cloneEvent({
          ...evt,
          updatedAt: now,
        });
        workingEvents.set(saved.id, saved);
        return cloneEvent(saved);
      }),
      delete: jest.fn(
        async (
          _entity: unknown,
          criteria: {
            id?: { _value?: string[] };
            status?: PaymentWebhookEventStatus;
          },
        ) => {
          const ids = criteria.id?._value ?? [];
          let affected = 0;
          for (const id of ids) {
            const found = workingEvents.get(id);
            if (
              found &&
              (!criteria.status || found.status === criteria.status)
            ) {
              workingEvents.delete(id);
              affected++;
            }
          }
          return { affected };
        },
      ),
      createQueryBuilder: jest.fn((entity?: unknown, alias?: string) => {
        if (entity === PaymentWebhookEvent || alias === 'evt') {
          let onLockedMode: string | undefined;
          let queryParams: Record<string, unknown> = {};
          let isPurge = false;
          let maxTake = 100;

          const qb = {
            setLock: jest.fn().mockReturnThis(),
            setOnLocked: jest.fn((mode: string) => {
              onLockedMode = mode;
              return qb;
            }),
            select: jest.fn(() => {
              isPurge = true;
              return qb;
            }),
            where: jest.fn((_c: string, params: Record<string, unknown>) => {
              queryParams = { ...queryParams, ...params };
              return qb;
            }),
            andWhere: jest.fn((_c: string, params: Record<string, unknown>) => {
              queryParams = { ...queryParams, ...params };
              return qb;
            }),
            orderBy: jest.fn().mockReturnThis(),
            addOrderBy: jest.fn().mockReturnThis(),
            take: jest.fn((limit: number) => {
              maxTake = limit;
              return qb;
            }),
            getMany: jest.fn(async () => {
              const now = queryParams.now as Date;
              const out: PaymentWebhookEvent[] = [];
              for (const evt of workingEvents.values()) {
                if (
                  onLockedMode === 'skip_locked' &&
                  store.lockedEventIds.has(evt.id)
                ) {
                  continue;
                }
                const isPollDue =
                  (evt.status === PaymentWebhookEventStatus.RECEIVED ||
                    evt.status === PaymentWebhookEventStatus.RETRYABLE) &&
                  evt.nextAttemptAt.getTime() <= now.getTime();
                const isStale =
                  evt.status === PaymentWebhookEventStatus.PROCESSING &&
                  evt.leaseExpiresAt !== null &&
                  evt.leaseExpiresAt !== undefined &&
                  evt.leaseExpiresAt.getTime() <= now.getTime();
                if (isPollDue || isStale) {
                  store.lockedEventIds.add(evt.id);
                  newlyLocked.push(evt.id);
                  out.push(cloneEvent(evt));
                  if (out.length >= maxTake) break;
                }
              }
              return out;
            }),
            getRawMany: jest.fn(async () => {
              if (!isPurge) return [];
              const cutoff = queryParams.cutoffDate as Date;
              return Array.from(workingEvents.values())
                .filter(
                  (evt) =>
                    evt.status === PaymentWebhookEventStatus.PROCESSED &&
                    evt.processedAt &&
                    evt.processedAt.getTime() < cutoff.getTime(),
                )
                .slice(0, maxTake)
                .map((evt) => ({ id: evt.id }));
            }),
          };
          return qb;
        }

        // Insert builder (orIgnore / ON CONFLICT DO NOTHING)
        let valuesPayload: Partial<PaymentWebhookEvent> = {};
        const insertQb = {
          insert: jest.fn().mockReturnThis(),
          into: jest.fn().mockReturnThis(),
          values: jest.fn((vals: Partial<PaymentWebhookEvent>) => {
            valuesPayload = vals;
            return insertQb;
          }),
          orIgnore: jest.fn().mockReturnThis(),
          returning: jest.fn().mockReturnThis(),
          execute: jest.fn(async () => {
            if (store.forceInsertFailure) {
              throw store.forceInsertFailure;
            }
            for (const existing of workingEvents.values()) {
              if (
                existing.provider === valuesPayload.provider &&
                existing.deduplicationKey === valuesPayload.deduplicationKey
              ) {
                return { identifiers: [], raw: [] };
              }
            }
            const now = new Date();
            const created: PaymentWebhookEvent = {
              id: `evt-${workingSeq.value++}`,
              provider: valuesPayload.provider ?? PaymentProvider.WOMPI,
              deduplicationKey: valuesPayload.deduplicationKey!,
              status:
                valuesPayload.status ?? PaymentWebhookEventStatus.RECEIVED,
              sanitizedPayload: valuesPayload.sanitizedPayload!,
              transactionId: valuesPayload.transactionId ?? null,
              merchantReference: valuesPayload.merchantReference ?? null,
              externalLinkId: valuesPayload.externalLinkId ?? null,
              orderId: valuesPayload.orderId ?? null,
              paymentId: valuesPayload.paymentId ?? null,
              paymentAttemptId: valuesPayload.paymentAttemptId ?? null,
              correlationId: valuesPayload.correlationId ?? null,
              attemptCount: valuesPayload.attemptCount ?? 0,
              receivedAt: valuesPayload.receivedAt ?? now,
              nextAttemptAt: valuesPayload.nextAttemptAt ?? now,
              leaseOwner: null,
              leaseExpiresAt: null,
              processedAt: null,
              lastError: null,
              createdAt: now,
              updatedAt: now,
            };
            workingEvents.set(created.id, created);
            return {
              identifiers: [{ id: created.id }],
              raw: [{ id: created.id }],
            };
          }),
        };
        return insertQb;
      }),
      getRepository: jest.fn((entity: unknown) => {
        if (entity === Payment) {
          return {
            findOne: jest.fn(
              async (opts: { where: Record<string, unknown> }) => {
                for (const p of store.payments.values()) {
                  if (
                    (!opts.where.id || p.id === opts.where.id) &&
                    (!opts.where.orderId || p.orderId === opts.where.orderId)
                  ) {
                    return { ...p };
                  }
                }
                return null;
              },
            ),
          };
        }
        if (entity === PaymentAttempt) {
          return {
            find: jest.fn(async (opts: { where: Record<string, unknown> }) => {
              return Array.from(store.attempts.values()).filter(
                (a) =>
                  (!opts.where.paymentId ||
                    a.paymentId === opts.where.paymentId) &&
                  (!opts.where.transactionId ||
                    a.transactionId === opts.where.transactionId),
              );
            }),
          };
        }
        return scopedRepo;
      }),
    } as unknown as EntityManager;

    try {
      const result = await work(txManager);
      // Commit working state to store
      store.events = workingEvents;
      store.seq = workingSeq.value;
      return result;
    } finally {
      for (const id of newlyLocked) {
        store.lockedEventIds.delete(id);
      }
    }
  };

  const webhookRepo = makeScopedRepo(() => store.events);
  Object.assign(webhookRepo, {
    manager: {
      transaction: jest.fn(runTx),
      getRepository: jest.fn((entity: unknown) => {
        if (entity === Payment) {
          return {
            findOne: jest.fn(
              async (opts: { where: Record<string, unknown> }) => {
                for (const p of store.payments.values()) {
                  if (
                    (!opts.where.id || p.id === opts.where.id) &&
                    (!opts.where.orderId || p.orderId === opts.where.orderId)
                  ) {
                    return { ...p };
                  }
                }
                return null;
              },
            ),
          };
        }
        if (entity === PaymentAttempt) {
          return {
            find: jest.fn(async (opts: { where: Record<string, unknown> }) => {
              return Array.from(store.attempts.values()).filter(
                (a) =>
                  (!opts.where.paymentId ||
                    a.paymentId === opts.where.paymentId) &&
                  (!opts.where.transactionId ||
                    a.transactionId === opts.where.transactionId),
              );
            }),
          };
        }
        return makeScopedRepo(() => store.events);
      }),
    },
  });

  return { webhookRepo };
}

describe('PaymentWebhookEventRepository (BE-WOMPI-09)', () => {
  const samplePayload = {
    IdTransaccion: 'tx-wompi-1',
    IdIntentoPago: 1,
    ResultadoTransaccion: 'ExitosaAprobada',
    CodigoAutorizacion: 'AUTH01',
    FechaTransaccion: '2026-12-15T18:30:00Z',
    Monto: 45.5,
    Cantidad: 1,
    EsProductiva: false,
    FormaPagoUtilizada: 'Tarjeta',
    ModuloUtilizado: 'EnlacePago',
    wompi_hash: 'secret-hmac-value',
    pan: '4111111111111111',
    cliente: { Email: 'cliente@example.com', Nombre: 'Cliente Test' },
    Aplicativo: { Id: 'app-1' },
    EnlacePago: { Id: 900123, IdentificadorEnlaceComercio: 'ORD-0001-ATT-1' },
  };

  it('resuelve PaymentWebhookEventRepository en módulo NestJS', async () => {
    const store = createStore();
    const { webhookRepo } = createBackedMock(store);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PaymentWebhookEventRepository,
        {
          provide: getRepositoryToken(PaymentWebhookEvent),
          useValue: webhookRepo,
        },
      ],
    }).compile();

    expect(moduleRef.get(PaymentWebhookEventRepository)).toBeDefined();
  });

  it('registra de forma durable e idempotente (CREATED luego DUPLICATE) sin guardar PII/PAN y hace rollback ante error DB', async () => {
    const store = createStore();
    const { webhookRepo } = createBackedMock(store);
    const repo = new PaymentWebhookEventRepository(webhookRepo);

    const first = await repo.recordInboundEvent({
      payload: samplePayload,
      correlationId: 'corr-order-1',
      orderId: 'order-1',
      paymentId: 'pay-1',
      paymentAttemptId: 'att-1',
    });
    expect(first.status).toBe('CREATED');
    expect(first.event.status).toBe(PaymentWebhookEventStatus.RECEIVED);
    expect(JSON.stringify(first.event.sanitizedPayload)).not.toContain(
      'cliente@example.com',
    );
    expect(JSON.stringify(first.event.sanitizedPayload)).not.toContain(
      '4111111111111111',
    );

    const dup = await repo.recordInboundEvent({ payload: samplePayload });
    expect(dup.status).toBe('DUPLICATE');
    expect(dup.event.id).toBe(first.event.id);
    expect(store.events.size).toBe(1);

    // Rollback completo ante error de escritura DB
    store.forceInsertFailure = new Error('DB connection lost');
    await expect(
      repo.recordInboundEvent({
        payload: {
          ...samplePayload,
          IdTransaccion: 'tx-will-rollback',
        },
      }),
    ).rejects.toThrow('DB connection lost');
    expect(store.events.size).toBe(1);
  });

  it('garantiza exclusividad entre dos workers concurrentes (SKIP LOCKED), reintentos, recuperación de lease expirado y estado terminal PROCESSED', async () => {
    const store = createStore();
    const { webhookRepo } = createBackedMock(store);
    const repo = new PaymentWebhookEventRepository(webhookRepo);

    const t0 = new Date('2026-12-15T18:00:00Z');
    const created = await repo.recordInboundEvent({
      payload: samplePayload,
      receivedAt: t0,
    });

    // Dos workers compiten simultáneamente
    const [claimW1, claimW2] = await Promise.all([
      repo.claimDueEventsBatch('worker-1', 10, 30_000, t0),
      repo.claimDueEventsBatch('worker-2', 10, 30_000, t0),
    ]);

    expect(claimW1.length + claimW2.length).toBe(1);
    const winner = claimW1.length === 1 ? 'worker-1' : 'worker-2';
    const loser = winner === 'worker-1' ? 'worker-2' : 'worker-1';

    // Worker perdedor no puede cerrar el evento del ganador
    await expect(repo.markProcessed(created.event.id, loser)).rejects.toThrow(
      PaymentWebhookLeaseError,
    );

    // Simular caída de worker y expiración del lease tras 31s -> nuevo worker lo retoma
    const tExpired = new Date(t0.getTime() + 31_000);
    const reclaimed = await repo.claimDueEventsBatch(
      'worker-recovery',
      10,
      30_000,
      tExpired,
    );
    expect(reclaimed).toHaveLength(1);
    expect(reclaimed[0].leaseOwner).toBe('worker-recovery');

    // Error recuperable -> RETRYABLE para t + 60s
    const retryAt = new Date(tExpired.getTime() + 60_000);
    const retried = await repo.markRetryable(
      created.event.id,
      'worker-recovery',
      retryAt,
      'Error temporal con Bearer tok_secret_99 y cliente@example.com',
    );
    expect(retried.status).toBe(PaymentWebhookEventStatus.RETRYABLE);
    expect(retried.attemptCount).toBe(1);
    expect(retried.leaseOwner).toBeNull();
    expect(retried.lastError).not.toContain('tok_secret_99');

    // Antes de retryAt no aparece en poll; en retryAt sí aparece
    const earlyPoll = await repo.claimDueEventsBatch(
      'worker-3',
      10,
      30_000,
      new Date(retryAt.getTime() - 1000),
    );
    expect(earlyPoll).toHaveLength(0);

    const duePoll = await repo.claimDueEventsBatch(
      'worker-3',
      10,
      30_000,
      retryAt,
    );
    expect(duePoll).toHaveLength(1);

    const done = await repo.markProcessed(
      created.event.id,
      'worker-3',
      {
        orderId: 'order-1',
        paymentId: 'pay-1',
        paymentAttemptId: 'att-1',
        correlationId: 'corr-order-1',
      },
      new Date(retryAt.getTime() + 500),
    );
    expect(done.status).toBe(PaymentWebhookEventStatus.PROCESSED);
    expect(done.leaseOwner).toBeNull();

    // Estado terminal PROCESSED nunca vuelve a procesarse ni a transición
    await expect(
      repo.markRetryable(created.event.id, 'worker-3', new Date(), 'err'),
    ).rejects.toThrow(PaymentWebhookStateError);
  });

  it('reconstruye cadena de auditoría completa Order -> Payment -> PaymentAttempt -> Webhook y purga solo PROCESSED vencidos', async () => {
    const store = createStore();
    const { webhookRepo } = createBackedMock(store);
    const repo = new PaymentWebhookEventRepository(webhookRepo);

    const oldDate = new Date('2026-01-01T10:00:00Z');
    const recentDate = new Date('2026-12-10T10:00:00Z');

    const oldEvt = await repo.recordInboundEvent({
      payload: samplePayload,
      orderId: 'order-1',
      paymentId: 'pay-1',
      paymentAttemptId: 'att-1',
      correlationId: 'corr-order-1',
      receivedAt: oldDate,
    });
    await repo.claimDueEventsBatch('w1', 10, 30_000, oldDate);
    await repo.markProcessed(
      oldEvt.event.id,
      'w1',
      undefined,
      new Date('2026-01-01T10:01:00Z'),
    );

    // Evento RETRYABLE antiguo (no debe purgarse aunque sea antiguo)
    const retryableEvt = await repo.recordInboundEvent({
      payload: { ...samplePayload, IdTransaccion: 'tx-pending-retry' },
      receivedAt: oldDate,
    });
    await repo.claimDueEventsBatch('w1', 10, 30_000, oldDate);
    await repo.markRetryable(
      retryableEvt.event.id,
      'w1',
      recentDate,
      'Pending',
    );

    // Reconstrucción de auditoría por orderId, transactionId y correlationId
    const byOrder = await repo.findAuditTrailByOrderId('order-1');
    expect(byOrder.orderId).toBe('order-1');
    expect(byOrder.payment?.id).toBe('pay-1');
    expect(byOrder.attempts).toHaveLength(1);
    expect(byOrder.webhookEvents).toHaveLength(1);
    expect(byOrder.correlationIds).toEqual(['corr-order-1']);

    const byTx = await repo.findAuditTrailByTransactionId('tx-wompi-1');
    expect(byTx.orderId).toBe('order-1');
    expect(byTx.webhookEvents).toHaveLength(1);

    const byCorr = await repo.findAuditTrailByCorrelationId('corr-order-1');
    expect(byCorr.payment?.id).toBe('pay-1');
    expect(byCorr.webhookEvents).toHaveLength(1);

    // Purga con corte de 90 días: elimina solo oldEvt (PROCESSED antiguo), preserva retryableEvt, Payment y Attempt
    const cutoff = new Date('2026-09-15T00:00:00Z');
    const deleted = await repo.purgeExpiredProcessedEvents(cutoff, 100);
    expect(deleted).toBe(1);
    expect(await repo.findById(oldEvt.event.id)).toBeNull();
    expect(await repo.findById(retryableEvt.event.id)).not.toBeNull();
    expect(store.payments.size).toBe(1);
    expect(store.attempts.size).toBe(1);
  });

  it('ningún DTO público de cliente ni controlador de órdenes expone PaymentWebhookEvent', () => {
    const backendSrcRoot = path.resolve(__dirname, '..', '..');
    const publicDtoAndControllerFiles = [
      path.join(
        backendSrcRoot,
        'orders/dto/customer-order-detail-response.dto.ts',
      ),
      path.join(
        backendSrcRoot,
        'orders/dto/customer-order-list-item-response.dto.ts',
      ),
      path.join(
        backendSrcRoot,
        'orders/controllers/customer-orders.controller.ts',
      ),
      path.join(backendSrcRoot, 'orders/orders.controller.ts'),
      path.join(backendSrcRoot, 'payments/payments.controller.ts'),
    ];

    for (const filePath of publicDtoAndControllerFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).not.toMatch(
        /PaymentWebhookEvent|sanitizedPayload|deduplicationKey|leaseOwner/i,
      );
    }
  });
});
