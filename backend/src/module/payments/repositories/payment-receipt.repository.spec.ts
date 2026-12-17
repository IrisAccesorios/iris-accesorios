import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { PaymentAttempt } from '../entities/payment-attempt.entity';
import { PaymentReceipt } from '../entities/payment-receipt.entity';
import { Payment } from '../entities/payment.entity';
import { PaymentAttemptEnvironment } from '../enums/payment-attempt-environment.enum';
import { PaymentAttemptStatus } from '../enums/payment-attempt-status.enum';
import { PaymentMethod } from '../enums/payment-method.enum';
import { PaymentProvider } from '../enums/payment-provider.enum';
import { PaymentReceiptStatus } from '../enums/payment-receipt-status.enum';
import { PaymentStatus } from '../enums/payment-status.enum';
import {
  PaymentReceiptAmountMismatchError,
  PaymentReceiptConflictError,
  PaymentReceiptConsistencyError,
  PaymentReceiptReadyInvariantError,
  PaymentReceiptValidationError,
} from '../wompi/domain/payment-receipt-metadata.validator';
import { PaymentReceiptRepository } from './payment-receipt.repository';

interface StoreState {
  payments: Map<string, Payment>;
  attempts: Map<string, PaymentAttempt>;
  receipts: Map<string, PaymentReceipt>;
  seq: number;
}

function createStore(): StoreState {
  const payment1 = {
    id: 'pay-1',
    orderId: 'order-1',
    paymentMethod: PaymentMethod.WOMPI,
    status: PaymentStatus.APPROVED,
    amount: '45.50',
    currency: 'USD',
  } as Payment;

  const payment2 = {
    id: 'pay-2',
    orderId: 'order-2',
    paymentMethod: PaymentMethod.WOMPI,
    status: PaymentStatus.APPROVED,
    amount: '99.00',
    currency: 'USD',
  } as Payment;

  const attempt1 = {
    id: 'att-1',
    paymentId: 'pay-1',
    provider: PaymentProvider.WOMPI,
    attemptNumber: 1,
    merchantReference: 'ORD-1-ATT-1',
    environment: PaymentAttemptEnvironment.TEST,
    status: PaymentAttemptStatus.APPROVED,
    transactionId: 'tx-wompi-100',
  } as PaymentAttempt;

  return {
    payments: new Map([
      [payment1.id, payment1],
      [payment2.id, payment2],
    ]),
    attempts: new Map([[attempt1.id, attempt1]]),
    receipts: new Map(),
    seq: 1,
  };
}

function createBackedMocks(store: StoreState) {
  const matchesWhere = (
    receipt: PaymentReceipt,
    where: Record<string, unknown>,
  ): boolean => {
    for (const [k, v] of Object.entries(where)) {
      if ((receipt as unknown as Record<string, unknown>)[k] !== v) {
        return false;
      }
    }
    return true;
  };

  const makeReceiptRepo = () =>
    ({
      findOne: jest.fn(async (opts: { where: Record<string, unknown> }) => {
        for (const r of store.receipts.values()) {
          if (matchesWhere(r, opts.where)) {
            return { ...r };
          }
        }
        return null;
      }),
      find: jest.fn(async (opts: { where: Record<string, unknown> }) => {
        return Array.from(store.receipts.values())
          .filter((r) => matchesWhere(r, opts.where))
          .map((r) => ({ ...r }));
      }),
      createQueryBuilder: jest.fn(() => {
        let statusesFilter: PaymentReceiptStatus[] | undefined;
        let nowFilter: Date | undefined;

        const qb = {
          where: jest.fn((clause: string, params: Record<string, unknown>) => {
            if (clause.includes('receipt.status IN')) {
              statusesFilter = params.statuses as PaymentReceiptStatus[];
            }
            return qb;
          }),
          andWhere: jest.fn(
            (clause: string, params: Record<string, unknown>) => {
              if (clause.includes('nextAttemptAt')) {
                nowFilter = params.now as Date;
              }
              return qb;
            },
          ),
          orderBy: jest.fn().mockReturnThis(),
          addOrderBy: jest.fn().mockReturnThis(),
          take: jest.fn().mockReturnThis(),
          getMany: jest.fn(async () => {
            return Array.from(store.receipts.values())
              .filter((r) => {
                if (statusesFilter && !statusesFilter.includes(r.status)) {
                  return false;
                }
                if (
                  nowFilter &&
                  r.nextAttemptAt &&
                  r.nextAttemptAt.getTime() > nowFilter.getTime()
                ) {
                  return false;
                }
                return true;
              })
              .map((r) => ({ ...r }));
          }),
        };
        return qb;
      }),
    }) as unknown as Repository<PaymentReceipt>;

  const runTx = async <T>(
    work: (m: EntityManager) => Promise<T>,
  ): Promise<T> => {
    const receiptRepoMock = makeReceiptRepo();
    const txManager = {
      findOne: jest.fn(
        async (entity: unknown, opts: { where: Record<string, unknown> }) => {
          if (entity === Payment) {
            const p = store.payments.get(opts.where.id as string);
            return p ? { ...p } : null;
          }
          if (entity === PaymentAttempt) {
            const a = store.attempts.get(opts.where.id as string);
            return a ? { ...a } : null;
          }
          if (entity === PaymentReceipt) {
            return (receiptRepoMock.findOne as jest.Mock)(opts);
          }
          return null;
        },
      ),
      create: jest.fn((_entity: unknown, data: Partial<PaymentReceipt>) => ({
        ...data,
      })),
      save: jest.fn(async (_entity: unknown, obj: PaymentReceipt) => {
        for (const existing of store.receipts.values()) {
          if (existing.id === obj.id) continue;
          if (
            existing.provider === obj.provider &&
            existing.transactionId === obj.transactionId
          ) {
            throw Object.assign(new Error('duplicate key'), {
              code: '23505',
              constraint: 'UQ_payment_receipts_provider_transaction',
            });
          }
        }
        const now = new Date();
        const saved: PaymentReceipt = {
          ...obj,
          id: obj.id ?? `receipt-${store.seq++}`,
          createdAt: obj.createdAt ?? now,
          updatedAt: now,
        };
        store.receipts.set(saved.id, saved);
        return { ...saved };
      }),
      getRepository: jest.fn(() => receiptRepoMock),
    } as unknown as EntityManager;

    return work(txManager);
  };

  const receiptRepo = makeReceiptRepo();
  Object.assign(receiptRepo, {
    manager: { transaction: jest.fn(runTx) },
  });
  const paymentRepo = {
    manager: { transaction: jest.fn(runTx) },
  } as unknown as Repository<Payment>;

  return { receiptRepo, paymentRepo };
}

describe('PaymentReceiptRepository (BE-WOMPI-08)', () => {
  const validSha256 = 'b'.repeat(64);

  it('resuelve PaymentReceiptRepository desde módulo NestJS', async () => {
    const store = createStore();
    const { receiptRepo, paymentRepo } = createBackedMocks(store);

    const moduleRef = await Test.createTestingModule({
      providers: [
        PaymentReceiptRepository,
        { provide: getRepositoryToken(PaymentReceipt), useValue: receiptRepo },
        { provide: getRepositoryToken(Payment), useValue: paymentRepo },
      ],
    }).compile();

    expect(moduleRef.get(PaymentReceiptRepository)).toBeDefined();
  });

  it('vincula Order <-> Payment <-> PaymentReceipt y distingue issuedAt (bancario) de storedAt (S3)', async () => {
    const store = createStore();
    const { receiptRepo, paymentRepo } = createBackedMocks(store);
    const repo = new PaymentReceiptRepository(receiptRepo, paymentRepo);

    const issuedAt = new Date('2026-12-15T18:05:00Z');
    const storedAt = new Date('2026-12-15T18:05:30Z');

    const pending = await repo.createPendingReceipt({
      paymentId: 'pay-1',
      orderId: 'order-1',
      paymentAttemptId: 'att-1',
      transactionId: 'tx-wompi-100',
      amount: '45.50',
      currency: 'USD',
      authorizationCode: 'AUTH100',
      issuedAt,
    });

    expect(pending.status).toBe(PaymentReceiptStatus.PENDING);
    expect(pending.issuedAt?.toISOString()).toBe(issuedAt.toISOString());
    expect(pending.storedAt).toBeNull();
    expect(pending.storageKey).toBeNull();

    const ready = await repo.markReady(pending.id, {
      storageKey: 'private/wompi-receipts/test/tx-wompi-100.png',
      mimeType: 'image/png',
      fileSize: 12345,
      sha256: validSha256,
      storedAt,
    });

    expect(ready.status).toBe(PaymentReceiptStatus.READY);
    expect(ready.issuedAt?.toISOString()).toBe(issuedAt.toISOString());
    expect(ready.storedAt?.toISOString()).toBe(storedAt.toISOString());
    expect(ready.mimeType).toBe('image/png');
    expect(ready.attemptCount).toBe(1);

    // La evidencia READY es inmutable
    await expect(
      repo.markReady(pending.id, {
        storageKey: 'private/wompi-receipts/test/other.png',
        mimeType: 'image/png',
        fileSize: 999,
        sha256: validSha256,
        storedAt: new Date(),
      }),
    ).rejects.toThrow(PaymentReceiptConflictError);
  });

  it('rechaza pedido inconsistente, intento cruzado, duplicado (provider, transactionId) y diferencia de 0.01 USD', async () => {
    const store = createStore();
    const { receiptRepo, paymentRepo } = createBackedMocks(store);
    const repo = new PaymentReceiptRepository(receiptRepo, paymentRepo);

    // orderId cruzado con pay-1
    await expect(
      repo.createPendingReceipt({
        paymentId: 'pay-1',
        orderId: 'order-2',
        transactionId: 'tx-cross-1',
        amount: '45.50',
      }),
    ).rejects.toThrow(PaymentReceiptConsistencyError);

    // paymentAttemptId cruzado (att-1 pertenece a pay-1, no a pay-2)
    await expect(
      repo.createPendingReceipt({
        paymentId: 'pay-2',
        orderId: 'order-2',
        paymentAttemptId: 'att-1',
        transactionId: 'tx-cross-2',
        amount: '99.00',
      }),
    ).rejects.toThrow(PaymentReceiptConsistencyError);

    // Discrepancia de 0.01 USD
    await expect(
      repo.createPendingReceipt({
        paymentId: 'pay-1',
        orderId: 'order-1',
        transactionId: 'tx-mismatch-cent',
        amount: '45.51',
      }),
    ).rejects.toThrow(PaymentReceiptAmountMismatchError);

    // Moneda diferente de USD
    await expect(
      repo.createPendingReceipt({
        paymentId: 'pay-1',
        orderId: 'order-1',
        transactionId: 'tx-bad-curr',
        amount: '45.50',
        currency: 'EUR',
      }),
    ).rejects.toThrow(PaymentReceiptAmountMismatchError);

    // Alta válida y rechazo de duplicado por (provider, transactionId)
    await repo.createPendingReceipt({
      paymentId: 'pay-1',
      orderId: 'order-1',
      transactionId: 'tx-dup-check',
      amount: '45.50',
    });

    await expect(
      repo.createPendingReceipt({
        paymentId: 'pay-1',
        orderId: 'order-1',
        transactionId: 'tx-dup-check',
        amount: '45.50',
      }),
    ).rejects.toThrow(PaymentReceiptConflictError);
  });

  it('impide marcar READY sin archivo válido, sanitiza lastError y consulta cola de recuperación', async () => {
    const store = createStore();
    const { receiptRepo, paymentRepo } = createBackedMocks(store);
    const repo = new PaymentReceiptRepository(receiptRepo, paymentRepo);

    const r = await repo.createPendingReceipt({
      paymentId: 'pay-1',
      orderId: 'order-1',
      transactionId: 'tx-recover-1',
      amount: '45.50',
      nextAttemptAt: new Date('2026-12-15T18:00:00Z'),
    });

    // Rechaza URL firmada en storageKey
    await expect(
      repo.markReady(r.id, {
        storageKey:
          'https://s3.neon.tech/bucket/private/tx.pdf?X-Amz-Signature=abc',
        mimeType: 'application/pdf',
        fileSize: 1024,
        sha256: validSha256,
        storedAt: new Date(),
      }),
    ).rejects.toThrow(PaymentReceiptValidationError);

    // Rechaza ausencia de sha256/storedAt
    await expect(
      repo.markReady(r.id, {
        storageKey: 'private/wompi-receipts/test/tx-recover-1.pdf',
        mimeType: 'application/pdf',
        fileSize: 1024,
        sha256: '',
        storedAt: new Date(),
      }),
    ).rejects.toThrow(PaymentReceiptReadyInvariantError);

    const retryAt = new Date('2026-12-15T18:05:00Z');
    const failed = await repo.markFailed(r.id, {
      errorMessage:
        'Timeout leyendo https://s3.neon.tech/file.pdf?X-Amz-Signature=secret99 con Bearer token_xyz y correo@example.com',
      nextAttemptAt: retryAt,
    });

    expect(failed.status).toBe(PaymentReceiptStatus.FAILED);
    expect(failed.attemptCount).toBe(1);
    expect(failed.lastError).not.toContain('secret99');
    expect(failed.lastError).not.toContain('token_xyz');
    expect(failed.lastError).not.toContain('correo@example.com');

    // Antes de retryAt no entra; en o después de retryAt sí entra al lote
    const beforeBatch = await repo.findPendingRecoveryBatch(
      new Date('2026-12-15T18:04:59Z'),
      50,
    );
    expect(beforeBatch).toHaveLength(0);

    const dueBatch = await repo.findPendingRecoveryBatch(
      new Date('2026-12-15T18:05:00Z'),
      50,
    );
    expect(dueBatch).toHaveLength(1);
    expect(dueBatch[0].id).toBe(r.id);
  });
});
