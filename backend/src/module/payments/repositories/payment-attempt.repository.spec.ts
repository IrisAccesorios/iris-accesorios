import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Order } from '../../orders/entities/order.entity';
import { PaymentAttempt } from '../entities/payment-attempt.entity';
import { Payment } from '../entities/payment.entity';
import { PaymentAttemptEnvironment } from '../enums/payment-attempt-environment.enum';
import { PaymentAttemptStatus } from '../enums/payment-attempt-status.enum';
import { PaymentMethod } from '../enums/payment-method.enum';
import { PaymentProvider } from '../enums/payment-provider.enum';
import { PaymentStatus } from '../enums/payment-status.enum';
import { WompiConfigService } from '../wompi/config/wompi-config.service';
import {
  InvalidPaymentAttemptTransitionError,
  InvalidPaymentAttemptUrlError,
  PaymentAttemptConflictError,
  PaymentAttemptEnvironmentMismatchError,
} from '../wompi/domain/payment-attempt-state.policy';
import { PaymentAttemptRepository } from './payment-attempt.repository';

interface InMemoryStore {
  payments: Map<string, Payment>;
  attempts: Map<string, PaymentAttempt>;
  paymentLocks: Map<string, Promise<void>>;
  seq: number;
}

function createStoreWithPayment(paymentId: string): InMemoryStore {
  const payment = {
    id: paymentId,
    orderId: 'order-1111',
    paymentMethod: PaymentMethod.WOMPI,
    status: PaymentStatus.PENDING,
    amount: '45.50',
    currency: 'USD',
  } as Payment;

  return {
    payments: new Map([[payment.id, payment]]),
    attempts: new Map(),
    paymentLocks: new Map(),
    seq: 1,
  };
}

function extractEqualsValue(where: Record<string, unknown>, key: string) {
  return where[key];
}

function extractInValues(
  where: Record<string, unknown>,
  key: string,
): unknown[] | null {
  const val = where[key] as { _type?: string; _value?: unknown[] } | undefined;
  if (
    val &&
    typeof val === 'object' &&
    val._type === 'in' &&
    Array.isArray(val._value)
  ) {
    return val._value;
  }
  return null;
}

function createBackedMocks(store: InMemoryStore) {
  let txChain: Promise<unknown> = Promise.resolve();

  const matchesWhere = (
    attempt: PaymentAttempt,
    where: Record<string, unknown>,
  ): boolean => {
    for (const key of Object.keys(where)) {
      const inVals = extractInValues(where, key);
      if (inVals) {
        if (
          !inVals.includes((attempt as unknown as Record<string, unknown>)[key])
        ) {
          return false;
        }
      } else {
        const expected = extractEqualsValue(where, key);
        if ((attempt as unknown as Record<string, unknown>)[key] !== expected) {
          return false;
        }
      }
    }
    return true;
  };

  const makeAttemptRepo = () =>
    ({
      findOne: jest.fn(async (opts: { where: Record<string, unknown> }) => {
        for (const a of store.attempts.values()) {
          if (matchesWhere(a, opts.where)) {
            return { ...a };
          }
        }
        return null;
      }),
      find: jest.fn(async (opts: { where: Record<string, unknown> }) => {
        return Array.from(store.attempts.values())
          .filter((a) => matchesWhere(a, opts.where))
          .sort((a, b) => a.attemptNumber - b.attemptNumber)
          .map((a) => ({ ...a }));
      }),
      createQueryBuilder: jest.fn(() => {
        let paymentIdFilter: string | undefined;
        let statusesFilter: PaymentAttemptStatus[] | undefined;
        let envFilter: PaymentAttemptEnvironment | undefined;

        const qb = {
          select: jest.fn().mockReturnThis(),
          where: jest.fn((clause: string, params: Record<string, unknown>) => {
            if (clause.includes('pa.paymentId')) {
              paymentIdFilter = params.paymentId as string;
            }
            if (clause.includes('attempt.status')) {
              statusesFilter = params.statuses as PaymentAttemptStatus[];
            }
            return qb;
          }),
          andWhere: jest.fn(
            (clause: string, params: Record<string, unknown>) => {
              if (clause.includes('attempt.environment')) {
                envFilter = params.environment as PaymentAttemptEnvironment;
              }
              return qb;
            },
          ),
          orderBy: jest.fn().mockReturnThis(),
          addOrderBy: jest.fn().mockReturnThis(),
          take: jest.fn().mockReturnThis(),
          getRawOne: jest.fn(async () => {
            let max = 0;
            for (const a of store.attempts.values()) {
              if (!paymentIdFilter || a.paymentId === paymentIdFilter) {
                if (a.attemptNumber > max) max = a.attemptNumber;
              }
            }
            return { maxAttemptNumber: String(max) };
          }),
          getMany: jest.fn(async () => {
            return Array.from(store.attempts.values())
              .filter((a) => {
                if (statusesFilter && !statusesFilter.includes(a.status)) {
                  return false;
                }
                if (envFilter && a.environment !== envFilter) {
                  return false;
                }
                return true;
              })
              .map((a) => ({ ...a }));
          }),
        };
        return qb;
      }),
    }) as unknown as Repository<PaymentAttempt>;

  const runTx = async <T>(
    work: (m: EntityManager) => Promise<T>,
  ): Promise<T> => {
    const run = txChain.then(async () => {
      const attemptRepoMock = makeAttemptRepo();
      const txManager = {
        findOne: jest.fn(
          async (entity: unknown, opts: { where: Record<string, unknown> }) => {
            if (entity === Payment) {
              const p = store.payments.get(opts.where.id as string);
              return p ? { ...p } : null;
            }
            if (entity === PaymentAttempt) {
              return (attemptRepoMock.findOne as jest.Mock)(opts);
            }
            return null;
          },
        ),
        createQueryBuilder: attemptRepoMock.createQueryBuilder,
        create: jest.fn((_entity: unknown, data: Partial<PaymentAttempt>) => ({
          ...data,
        })),
        save: jest.fn(async (_entity: unknown, entityObj: PaymentAttempt) => {
          // Simular restricciones UNIQUE de PostgreSQL en memoria
          for (const existing of store.attempts.values()) {
            if (existing.id === entityObj.id) continue;

            if (existing.merchantReference === entityObj.merchantReference) {
              const pgErr = Object.assign(new Error('duplicate key'), {
                code: '23505',
                constraint: 'UQ_payment_attempts_merchant_reference',
              });
              throw pgErr;
            }
            if (
              entityObj.transactionId &&
              existing.provider === entityObj.provider &&
              existing.transactionId === entityObj.transactionId
            ) {
              const pgErr = Object.assign(new Error('duplicate key'), {
                code: '23505',
                constraint: 'UQ_payment_attempts_provider_transaction',
              });
              throw pgErr;
            }
            if (
              ['CREATING', 'ACTIVE', 'UNKNOWN'].includes(entityObj.status) &&
              existing.paymentId === entityObj.paymentId &&
              ['CREATING', 'ACTIVE', 'UNKNOWN'].includes(existing.status)
            ) {
              const pgErr = Object.assign(new Error('duplicate key'), {
                code: '23505',
                constraint: 'UQ_payment_attempts_single_chargeable_per_payment',
              });
              throw pgErr;
            }
          }

          const now = new Date();
          const saved: PaymentAttempt = {
            ...entityObj,
            id: entityObj.id ?? `attempt-${store.seq++}`,
            createdAt: entityObj.createdAt ?? now,
            updatedAt: now,
          };
          store.attempts.set(saved.id, saved);
          return { ...saved };
        }),
        getRepository: jest.fn(() => attemptRepoMock),
      } as unknown as EntityManager;

      return work(txManager);
    });
    txChain = run.catch(() => undefined);
    return run;
  };

  const attemptRepo = makeAttemptRepo();
  const paymentRepo = {
    manager: {
      transaction: jest.fn(runTx),
    },
  } as unknown as Repository<Payment>;
  Object.assign(attemptRepo, {
    manager: { transaction: jest.fn(runTx) },
  });

  return { attemptRepo, paymentRepo };
}

describe('PaymentAttemptRepository (BE-WOMPI-07)', () => {
  it('resuelve PaymentAttemptRepository en módulo NestJS sin dependencias circulares', async () => {
    const store = createStoreWithPayment('payment-1');
    const { attemptRepo, paymentRepo } = createBackedMocks(store);

    const moduleRef = await Test.createTestingModule({
      providers: [
        PaymentAttemptRepository,
        WompiConfigService,
        {
          provide: ConfigService,
          useValue: {
            get: (k: string) => (k === 'WOMPI_ENV' ? 'test' : undefined),
          },
        },
        { provide: getRepositoryToken(PaymentAttempt), useValue: attemptRepo },
        { provide: getRepositoryToken(Payment), useValue: paymentRepo },
        { provide: getRepositoryToken(Order), useValue: {} },
      ],
    }).compile();

    const repo = moduleRef.get(PaymentAttemptRepository);
    expect(repo).toBeDefined();
  });

  it('mantiene múltiples PaymentAttempt sobre el mismo Payment (1:N) una vez cerrado el intento previo y recupera estado tras reinicio', async () => {
    const store = createStoreWithPayment('payment-1');
    const firstMocks = createBackedMocks(store);
    const wompiTestConfig = new WompiConfigService({
      get: (k: string) => (k === 'WOMPI_ENV' ? 'test' : undefined),
    } as ConfigService);

    const repo1 = new PaymentAttemptRepository(
      firstMocks.attemptRepo,
      firstMocks.paymentRepo,
      wompiTestConfig,
    );

    const expiresAt = new Date('2026-12-15T20:00:00Z');
    const attempt1 = await repo1.createAttempt({
      paymentId: 'payment-1',
      merchantReference: 'ORD-0001-ATT-1',
      expiresAt,
      environment: PaymentAttemptEnvironment.TEST,
    });
    expect(attempt1.attemptNumber).toBe(1);
    expect(attempt1.status).toBe(PaymentAttemptStatus.CREATING);

    await repo1.transitionStatus(attempt1.id, {
      toStatus: PaymentAttemptStatus.ACTIVE,
      externalLinkId: 900123,
      paymentUrl: 'https://lk.wompi.sv/MockLink01',
    });

    // Simular reinicio creando nueva instancia del repositorio sobre el mismo almacenamiento persistido
    const secondMocks = createBackedMocks(store);
    const repo2 = new PaymentAttemptRepository(
      secondMocks.attemptRepo,
      secondMocks.paymentRepo,
      wompiTestConfig,
    );

    const recovered = await repo2.findById(attempt1.id);
    expect(recovered).not.toBeNull();
    expect(recovered?.externalLinkId).toBe('900123');
    expect(recovered?.paymentUrl).toBe('https://lk.wompi.sv/MockLink01');
    expect(recovered?.expiresAt.toISOString()).toBe(expiresAt.toISOString());
    expect(recovered?.environment).toBe(PaymentAttemptEnvironment.TEST);
    expect(recovered?.status).toBe(PaymentAttemptStatus.ACTIVE);

    // Cerrar intento 1 como EXPIRED y crear intento 2 sobre el MISMO payment-1 (sin crear otro Payment)
    await repo2.transitionStatus(attempt1.id, {
      toStatus: PaymentAttemptStatus.EXPIRED,
    });

    const attempt2 = await repo2.createAttempt({
      paymentId: 'payment-1',
      merchantReference: 'ORD-0001-ATT-2',
      expiresAt: new Date('2026-12-15T20:30:00Z'),
      environment: PaymentAttemptEnvironment.TEST,
    });
    expect(attempt2.attemptNumber).toBe(2);
    expect(store.payments.size).toBe(1);

    const list = await repo2.findByPaymentId('payment-1');
    expect(list.map((a) => a.attemptNumber)).toEqual([1, 2]);
  });

  it('garantiza ante dos creaciones concurrentes un único intento cobrable por Payment', async () => {
    const store = createStoreWithPayment('payment-1');
    const mocks = createBackedMocks(store);
    const repo = new PaymentAttemptRepository(
      mocks.attemptRepo,
      mocks.paymentRepo,
    );

    const results = await Promise.allSettled([
      repo.createAttempt({
        paymentId: 'payment-1',
        merchantReference: 'ORD-CONC-1',
        expiresAt: new Date('2026-12-15T20:00:00Z'),
        environment: PaymentAttemptEnvironment.TEST,
      }),
      repo.createAttempt({
        paymentId: 'payment-1',
        merchantReference: 'ORD-CONC-2',
        expiresAt: new Date('2026-12-15T20:00:00Z'),
        environment: PaymentAttemptEnvironment.TEST,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(PaymentAttemptConflictError);
  });

  it('rechaza merchantReference duplicado y (provider, transactionId) duplicado', async () => {
    const store = createStoreWithPayment('payment-1');
    store.payments.set('payment-2', {
      id: 'payment-2',
      orderId: 'order-2222',
      paymentMethod: PaymentMethod.WOMPI,
      status: PaymentStatus.PENDING,
      amount: '25.00',
      currency: 'USD',
    } as Payment);

    const mocks = createBackedMocks(store);
    const repo = new PaymentAttemptRepository(
      mocks.attemptRepo,
      mocks.paymentRepo,
    );

    const a1 = await repo.createAttempt({
      paymentId: 'payment-1',
      merchantReference: 'DUP-REF-001',
      expiresAt: new Date('2026-12-15T20:00:00Z'),
      environment: PaymentAttemptEnvironment.TEST,
    });
    await repo.transitionStatus(a1.id, {
      toStatus: PaymentAttemptStatus.ACTIVE,
      externalLinkId: '1001',
      paymentUrl: 'https://lk.wompi.sv/1001',
    });
    await repo.transitionStatus(a1.id, {
      toStatus: PaymentAttemptStatus.APPROVED,
      transactionId: 'tx-unique-999',
      authorizationCode: 'AUTH99',
      confirmedAt: new Date(),
    });

    // Intentar reutilizar merchantReference en otro pago
    await expect(
      repo.createAttempt({
        paymentId: 'payment-2',
        merchantReference: 'DUP-REF-001',
        expiresAt: new Date('2026-12-15T20:00:00Z'),
        environment: PaymentAttemptEnvironment.TEST,
      }),
    ).rejects.toThrow(PaymentAttemptConflictError);

    // Crear intento válido para payment-2 e intentar aplicar mismo transactionId
    const a2 = await repo.createAttempt({
      paymentId: 'payment-2',
      merchantReference: 'REF-002',
      expiresAt: new Date('2026-12-15T20:00:00Z'),
      environment: PaymentAttemptEnvironment.TEST,
    });
    await repo.transitionStatus(a2.id, {
      toStatus: PaymentAttemptStatus.ACTIVE,
      externalLinkId: '1002',
      paymentUrl: 'https://lk.wompi.sv/1002',
    });

    await expect(
      repo.transitionStatus(a2.id, {
        toStatus: PaymentAttemptStatus.APPROVED,
        transactionId: 'tx-unique-999',
      }),
    ).rejects.toThrow(PaymentAttemptConflictError);
  });

  it('bloquea paymentUrl insegura, transiciones inválidas y mezcla entre test y production', async () => {
    const store = createStoreWithPayment('payment-1');
    const mocks = createBackedMocks(store);
    const repo = new PaymentAttemptRepository(
      mocks.attemptRepo,
      mocks.paymentRepo,
    );

    // Rechaza intento en production cuando se espera test
    await expect(
      repo.createAttempt({
        paymentId: 'payment-1',
        merchantReference: 'ENV-MISMATCH',
        expiresAt: new Date('2026-12-15T20:00:00Z'),
        environment: PaymentAttemptEnvironment.PRODUCTION,
        expectedEnvironment: PaymentAttemptEnvironment.TEST,
      }),
    ).rejects.toThrow(PaymentAttemptEnvironmentMismatchError);

    // Rechaza URL HTTP no segura al crear
    await expect(
      repo.createAttempt({
        paymentId: 'payment-1',
        merchantReference: 'BAD-URL',
        expiresAt: new Date('2026-12-15T20:00:00Z'),
        environment: PaymentAttemptEnvironment.TEST,
        paymentUrl: 'http://lk.wompi.sv/inseguro',
      }),
    ).rejects.toThrow(InvalidPaymentAttemptUrlError);

    const a1 = await repo.createAttempt({
      paymentId: 'payment-1',
      merchantReference: 'VALID-REF-1',
      expiresAt: new Date('2026-12-15T20:00:00Z'),
      environment: PaymentAttemptEnvironment.TEST,
    });

    // Rechaza transición prohibida CREATING -> APPROVED directa
    await expect(
      repo.transitionStatus(a1.id, {
        toStatus: PaymentAttemptStatus.APPROVED,
      }),
    ).rejects.toThrow(InvalidPaymentAttemptTransitionError);

    // Intento de test no puede leerse bajo expectativa production
    await expect(
      repo.findByMerchantReference(
        'VALID-REF-1',
        PaymentAttemptEnvironment.PRODUCTION,
      ),
    ).rejects.toThrow(PaymentAttemptEnvironmentMismatchError);

    await expect(
      repo.findById(a1.id, PaymentAttemptEnvironment.PRODUCTION),
    ).rejects.toThrow(PaymentAttemptEnvironmentMismatchError);

    // Transición válida y consulta de lote para conciliación
    await repo.transitionStatus(a1.id, {
      toStatus: PaymentAttemptStatus.UNKNOWN,
      failureReason: 'Timeout con Bearer secret.token.123',
    });

    const batch = await repo.findPendingReconciliationBatch(
      new Date('2026-12-15T19:00:00Z'),
      25,
      PaymentAttemptEnvironment.TEST,
    );
    expect(batch).toHaveLength(1);
    expect(batch[0].failureReason).not.toContain('secret.token.123');
    expect(batch[0].provider).toBe(PaymentProvider.WOMPI);
  });
});
