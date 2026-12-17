import { Logger } from '@nestjs/common';
import { Order } from '../../../orders/entities/order.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentAttemptEnvironment } from '../../enums/payment-attempt-environment.enum';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentTransitionOrigin } from '../domain/wompi-domain.contracts';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { WompiReconciliationSchedulerService } from './wompi-reconciliation-scheduler.service';

describe('WompiReconciliationSchedulerService (BE-WOMPI-27)', () => {
  const now = new Date('2026-12-15T21:30:00.000Z');

  const makeDeps = () => {
    const attemptRepo: any = {
      findPendingReconciliationBatch: jest.fn().mockResolvedValue([]),
      transitionStatus: jest
        .fn()
        .mockImplementation(async (_id: string, input: any) => ({
          id: _id,
          status: input.toStatus,
          externalLinkId: input.externalLinkId ?? '9001',
          merchantReference: 'IRIS-ORD1-ABCD',
          environment: PaymentAttemptEnvironment.SANDBOX,
          expiresAt: new Date('2026-12-15T22:00:00.000Z'),
        })),
      scheduleReconciliationRetry: jest.fn().mockResolvedValue({}),
    };

    const wompiHttp: any = {
      getEnlacePago: jest.fn(),
      requestJson: jest.fn(),
    };

    const verifier: any = {
      verifyTransaction: jest.fn(),
    };

    const wompiConfig: any = {
      isEnabled: jest.fn().mockReturnValue(true),
      getTimings: jest.fn().mockReturnValue({
        reservationTtlMinutes: 15,
        reconciliationMarginMinutes: 5,
        httpTimeoutMs: 7000,
      }),
    };

    const dataSource: any = {
      query: jest.fn().mockResolvedValue([{ locked: true }]),
      manager: {
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Payment) {
            return {
              id: 'pay-1',
              orderId: 'ord-1',
              amount: '44.00',
              currency: 'USD',
            };
          }
          if (cls === Order) {
            return { id: 'ord-1', totalAmount: '44.00' };
          }
          return null;
        }),
      },
    };

    const finalizationPort: any = {
      finalizeFromGatewayNotification: jest.fn().mockResolvedValue({
        orderId: 'ord-1',
        paymentId: 'pay-1',
        alreadyFinalized: false,
      }),
    };

    const scheduler = new WompiReconciliationSchedulerService(
      attemptRepo,
      wompiHttp,
      verifier,
      wompiConfig,
      dataSource,
      finalizationPort,
    );

    return {
      scheduler,
      attemptRepo,
      wompiHttp,
      verifier,
      dataSource,
      finalizationPort,
    };
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('recupera y finaliza idempotentemente un pago aprobado cuyo webhook se perdió', async () => {
    const { scheduler, attemptRepo, wompiHttp, verifier, finalizationPort } =
      makeDeps();

    attemptRepo.findPendingReconciliationBatch.mockResolvedValueOnce([
      {
        id: 'att-lost-wh',
        paymentId: 'pay-1',
        status: PaymentAttemptStatus.ACTIVE,
        externalLinkId: '9001',
        merchantReference: 'IRIS-ORD1-ABCD',
        environment: PaymentAttemptEnvironment.SANDBOX,
        expiresAt: new Date('2026-12-15T22:00:00.000Z'),
        createdAt: new Date('2026-12-15T21:25:00.000Z'),
      },
    ]);

    wompiHttp.getEnlacePago.mockResolvedValueOnce({
      idEnlace: 9001,
      idTransaccion: 'tx-recovered-1',
    });

    verifier.verifyTransaction.mockResolvedValueOnce({
      approved: true,
      status: 'APPROVED',
      transactionId: 'tx-recovered-1',
      authorizationCode: 'AUTH-REC-1',
      verifiedAmountCents: 4400,
      issuedAt: now,
      evidence: {
        source: PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API,
        transactionId: 'tx-recovered-1',
      },
    });

    const result = await scheduler.runReconciliationCycle({ now });

    expect(result.recoveredApprovedCount).toBe(1);
    expect(
      finalizationPort.finalizeFromGatewayNotification,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'ord-1',
        transactionId: 'tx-recovered-1',
        gatewayStatus: 'APPROVED',
      }),
    );
  });

  it('aplica exclusión mutua con pg_try_advisory_lock cuando dos instancias ejecutan en paralelo', async () => {
    const deps1 = makeDeps();
    const deps2 = makeDeps();

    let releaseLock!: () => void;
    const hold = new Promise<void>((r) => {
      releaseLock = r;
    });

    deps1.attemptRepo.findPendingReconciliationBatch.mockImplementationOnce(
      async () => {
        await hold;
        return [];
      },
    );
    // Instancia 2 recibe locked=false del advisory lock
    deps2.dataSource.query.mockResolvedValueOnce([{ locked: false }]);

    const p1 = deps1.scheduler.runReconciliationCycle({ now });
    const res2 = await deps2.scheduler.runReconciliationCycle({ now });
    releaseLock();
    const res1 = await p1;

    expect(res2.skippedDueToLock).toBe(true);
    expect(
      deps2.attemptRepo.findPendingReconciliationBatch,
    ).not.toHaveBeenCalled();
    expect(res1.skippedDueToLock).toBe(false);
  });

  it('mantiene vigente el enlace sin actividad (nunca FAILED) y marca FAILED solo ante rechazo bancario confirmado', async () => {
    const { scheduler, attemptRepo, wompiHttp, verifier } = makeDeps();

    attemptRepo.findPendingReconciliationBatch.mockResolvedValueOnce([
      {
        id: 'att-no-activity',
        paymentId: 'pay-1',
        status: PaymentAttemptStatus.ACTIVE,
        externalLinkId: '9001',
        merchantReference: 'IRIS-NO-ACT',
        environment: PaymentAttemptEnvironment.SANDBOX,
        expiresAt: new Date('2026-12-15T22:00:00.000Z'),
        createdAt: new Date('2026-12-15T21:25:00.000Z'),
      },
      {
        id: 'att-declined',
        paymentId: 'pay-1',
        status: PaymentAttemptStatus.ACTIVE,
        externalLinkId: '9002',
        merchantReference: 'IRIS-DECLINED',
        environment: PaymentAttemptEnvironment.SANDBOX,
        expiresAt: new Date('2026-12-15T22:00:00.000Z'),
        createdAt: new Date('2026-12-15T21:25:00.000Z'),
      },
    ]);

    wompiHttp.getEnlacePago
      .mockResolvedValueOnce({ idEnlace: 9001, estaActivo: true })
      .mockResolvedValueOnce({ idEnlace: 9002, idTransaccion: 'tx-decl-1' });

    verifier.verifyTransaction.mockResolvedValueOnce({
      approved: false,
      status: 'DECLINED',
      transactionId: 'tx-decl-1',
      failureReason: 'Fondos insuficientes',
    });

    const result = await scheduler.runReconciliationCycle({ now });

    expect(result.keptPendingCount).toBe(1);
    expect(result.confirmedDeclinedCount).toBe(1);
    expect(attemptRepo.scheduleReconciliationRetry).toHaveBeenCalledWith(
      'att-no-activity',
      expect.objectContaining({ reconcileAttempts: 1 }),
    );
    expect(attemptRepo.transitionStatus).toHaveBeenCalledWith(
      'att-declined',
      expect.objectContaining({ toStatus: PaymentAttemptStatus.FAILED }),
    );
  });

  it('resuelve creación ambigua UNKNOWN mediante filtro soportado identificadorEnlaceComercio y alerta si UNKNOWN es prolongado', async () => {
    const { scheduler, attemptRepo, wompiHttp } = makeDeps();
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    attemptRepo.findPendingReconciliationBatch.mockResolvedValueOnce([
      {
        id: 'att-unk-resolved',
        paymentId: 'pay-1',
        status: PaymentAttemptStatus.UNKNOWN,
        externalLinkId: null,
        merchantReference: 'IRIS-UNK-RES',
        environment: PaymentAttemptEnvironment.SANDBOX,
        expiresAt: new Date('2026-12-15T22:00:00.000Z'),
        createdAt: new Date('2026-12-15T21:28:00.000Z'),
      },
      {
        id: 'att-unk-prolonged',
        paymentId: 'pay-1',
        status: PaymentAttemptStatus.UNKNOWN,
        externalLinkId: null,
        merchantReference: 'IRIS-UNK-OLD',
        environment: PaymentAttemptEnvironment.SANDBOX,
        expiresAt: new Date('2026-12-15T22:00:00.000Z'),
        createdAt: new Date('2026-12-15T21:00:00.000Z'), // > 5 min margin
      },
    ]);

    wompiHttp.requestJson
      .mockResolvedValueOnce([
        {
          idEnlace: 777,
          identificadorEnlaceComercio: 'IRIS-UNK-RES',
          urlEnlace: 'https://sandbox.wompi.sv/l/777',
        },
      ])
      .mockResolvedValueOnce([]);

    wompiHttp.getEnlacePago.mockResolvedValueOnce({
      idEnlace: 777,
      estaActivo: true,
    });

    const result = await scheduler.runReconciliationCycle({ now });

    expect(attemptRepo.transitionStatus).toHaveBeenCalledWith(
      'att-unk-resolved',
      expect.objectContaining({
        toStatus: PaymentAttemptStatus.ACTIVE,
        externalLinkId: '777',
      }),
    );
    expect(result.prolongedUnknownAlerts).toBe(1);
    expect(warnSpy.mock.calls.map((c) => String(c[0])).join('\n')).toContain(
      '[ALERT_PROLONGED_UNKNOWN]',
    );
  });

  it('maneja paginación y 429 con Retry-After programando nextReconcileAt para recuperación limpia', async () => {
    const { scheduler, attemptRepo, wompiHttp } = makeDeps();

    attemptRepo.findPendingReconciliationBatch
      .mockResolvedValueOnce([
        {
          id: 'att-p1',
          paymentId: 'pay-1',
          status: PaymentAttemptStatus.ACTIVE,
          externalLinkId: '9101',
          merchantReference: 'IRIS-P1',
          environment: PaymentAttemptEnvironment.SANDBOX,
          reconcileAttempts: 0,
          expiresAt: new Date('2026-12-15T22:00:00.000Z'),
          createdAt: new Date('2026-12-15T21:28:00.000Z'),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-p2',
          paymentId: 'pay-1',
          status: PaymentAttemptStatus.ACTIVE,
          externalLinkId: '9102',
          merchantReference: 'IRIS-P2',
          environment: PaymentAttemptEnvironment.SANDBOX,
          reconcileAttempts: 0,
          expiresAt: new Date('2026-12-15T22:00:00.000Z'),
          createdAt: new Date('2026-12-15T21:28:00.000Z'),
        },
      ]);

    wompiHttp.getEnlacePago
      .mockRejectedValueOnce(
        new WompiApiError(WompiApiErrorCode.WOMPI_RATE_LIMITED, '429', {
          httpStatus: 429,
          retryable: true,
          ambiguous: false,
          retryAfterMs: 120_000,
        }),
      )
      .mockResolvedValueOnce({ idEnlace: 9102, estaActivo: true });

    const result = await scheduler.runReconciliationCycle({
      batchSize: 1,
      maxPages: 2,
      now,
    });

    expect(result.evaluatedCount).toBe(2);
    expect(result.rateLimitedCount).toBe(1);
    expect(attemptRepo.scheduleReconciliationRetry).toHaveBeenCalledWith(
      'att-p1',
      expect.objectContaining({
        reconcileAttempts: 1,
        nextReconcileAt: new Date(now.getTime() + 120_000),
      }),
    );
  });
});
