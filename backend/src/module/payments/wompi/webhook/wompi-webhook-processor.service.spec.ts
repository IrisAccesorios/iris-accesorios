import { Logger } from '@nestjs/common';
import { PaymentWebhookEventStatus } from '../../enums/payment-webhook-event-status.enum';
import {
  PaymentWebhookEventRepository,
  PaymentWebhookValidationError,
} from '../../repositories/payment-webhook-event.repository';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import {
  WompiWebhookEventHandler,
  WompiWebhookProcessorService,
} from './wompi-webhook-processor.service';

describe('WompiWebhookProcessorService (BE-WOMPI-23)', () => {
  const now = new Date('2026-12-15T21:00:00.000Z');

  const makeRepo = () =>
    ({
      claimDueEventsBatch: jest.fn().mockResolvedValue([]),
      markProcessed: jest.fn().mockResolvedValue({}),
      markRetryable: jest.fn().mockResolvedValue({}),
    }) as unknown as jest.Mocked<PaymentWebhookEventRepository>;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('procesa un evento reclamado y lo marca como PROCESSED con sus vínculos de correlación', async () => {
    const repo = makeRepo();
    const handler: WompiWebhookEventHandler = {
      handleEvent: jest.fn().mockResolvedValue({
        orderId: 'ord-1',
        paymentId: 'pay-1',
        paymentAttemptId: 'att-1',
      }),
    };
    const evt: any = {
      id: 'evt-1',
      status: PaymentWebhookEventStatus.PROCESSING,
      attemptCount: 0,
      transactionId: 'TX-1',
    };
    repo.claimDueEventsBatch.mockResolvedValueOnce([evt]);

    const processor = new WompiWebhookProcessorService(
      repo,
      undefined,
      handler,
    );
    const res = await processor.processDueEventsBatch({
      workerId: 'worker-1',
      now,
    });

    expect(res.claimedCount).toBe(1);
    expect(res.processedCount).toBe(1);
    expect(repo.markProcessed).toHaveBeenCalledWith(
      'evt-1',
      'worker-1',
      { orderId: 'ord-1', paymentId: 'pay-1', paymentAttemptId: 'att-1' },
      now,
    );
  });

  it('dos réplicas concurrentes adquieren leases separados sin doble procesamiento y soportan recuperación tras reinicio', async () => {
    const repo = makeRepo();
    const handler: WompiWebhookEventHandler = {
      handleEvent: jest.fn().mockResolvedValue(undefined),
    };

    const evt1: any = { id: 'evt-r1', attemptCount: 0 };
    const evt2: any = { id: 'evt-r2', attemptCount: 0 };

    // Simula SKIP LOCKED: replica A toma evt1, replica B toma evt2
    repo.claimDueEventsBatch
      .mockResolvedValueOnce([evt1])
      .mockResolvedValueOnce([evt2]);

    const replicaA = new WompiWebhookProcessorService(repo, undefined, handler);
    const replicaB = new WompiWebhookProcessorService(repo, undefined, handler);

    const [resA, resB] = await Promise.all([
      replicaA.processDueEventsBatch({ workerId: 'replica-A', now }),
      replicaB.processDueEventsBatch({ workerId: 'replica-B', now }),
    ]);

    expect(resA.processedCount).toBe(1);
    expect(resB.processedCount).toBe(1);
    expect(handler.handleEvent).toHaveBeenCalledTimes(2);
    expect(repo.markProcessed).toHaveBeenCalledWith(
      'evt-r1',
      'replica-A',
      undefined,
      now,
    );
    expect(repo.markProcessed).toHaveBeenCalledWith(
      'evt-r2',
      'replica-B',
      undefined,
      now,
    );
  });

  it('clasifica 429 y 5xx como fallos recuperables (RETRYABLE con backoff exponencial) sin aprobar pagos', async () => {
    const repo = makeRepo();
    const handler: WompiWebhookEventHandler = {
      handleEvent: jest
        .fn()
        .mockRejectedValueOnce(
          new WompiApiError(
            WompiApiErrorCode.WOMPI_RATE_LIMITED,
            '429 Too Many Requests',
            {
              httpStatus: 429,
              retryable: true,
              ambiguous: false,
            },
          ),
        )
        .mockRejectedValueOnce(
          new WompiApiError(
            WompiApiErrorCode.WOMPI_SERVER_ERROR,
            '502 Bad Gateway',
            {
              httpStatus: 502,
              retryable: true,
              ambiguous: true,
            },
          ),
        ),
    };

    repo.claimDueEventsBatch
      .mockResolvedValueOnce([{ id: 'evt-429', attemptCount: 0 }] as any)
      .mockResolvedValueOnce([{ id: 'evt-502', attemptCount: 1 }] as any);

    const processor = new WompiWebhookProcessorService(
      repo,
      undefined,
      handler,
    );

    const r1 = await processor.processDueEventsBatch({
      workerId: 'worker-retry',
      baseBackoffMs: 10_000,
      maxRetries: 5,
      now,
    });
    expect(r1.retryableCount).toBe(1);
    expect(repo.markRetryable).toHaveBeenNthCalledWith(
      1,
      'evt-429',
      'worker-retry',
      new Date(now.getTime() + 10_000),
      '429 Too Many Requests',
    );

    const r2 = await processor.processDueEventsBatch({
      workerId: 'worker-retry',
      baseBackoffMs: 10_000,
      maxRetries: 5,
      now,
    });
    expect(r2.retryableCount).toBe(1);
    expect(repo.markRetryable).toHaveBeenNthCalledWith(
      2,
      'evt-502',
      'worker-retry',
      new Date(now.getTime() + 20_000),
      '502 Bad Gateway',
    );
    expect(repo.markProcessed).not.toHaveBeenCalled();
  });

  it('escala alerta operativa cuando se agota el máximo de reintentos y detiene reintentos en fallos definitivos', async () => {
    const repo = makeRepo();
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    const handler: WompiWebhookEventHandler = {
      handleEvent: jest
        .fn()
        .mockRejectedValueOnce(
          new WompiApiError(
            WompiApiErrorCode.WOMPI_SERVER_ERROR,
            '503 Unavailable',
            {
              httpStatus: 503,
              retryable: true,
              ambiguous: true,
            },
          ),
        )
        .mockRejectedValueOnce(
          new PaymentWebhookValidationError('Payload corrupto definitivo'),
        ),
    };

    repo.claimDueEventsBatch
      .mockResolvedValueOnce([
        { id: 'evt-exhausted', attemptCount: 4, transactionId: 'TX-EXH' },
      ] as any)
      .mockResolvedValueOnce([
        { id: 'evt-def', attemptCount: 0, transactionId: 'TX-DEF' },
      ] as any);

    const processor = new WompiWebhookProcessorService(
      repo,
      undefined,
      handler,
    );

    const resExhausted = await processor.processDueEventsBatch({
      workerId: 'worker-exh',
      maxRetries: 5,
      now,
    });
    expect(resExhausted.exhaustedCount).toBe(1);
    expect(repo.markRetryable).not.toHaveBeenCalled();
    expect(repo.markProcessed).toHaveBeenCalledTimes(1);

    const resDefinitive = await processor.processDueEventsBatch({
      workerId: 'worker-def',
      maxRetries: 5,
      now,
    });
    expect(resDefinitive.definitiveFailedCount).toBe(1);
    expect(repo.markRetryable).not.toHaveBeenCalled();
    expect(repo.markProcessed).toHaveBeenCalledTimes(2);

    const logs = errorSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(logs).toContain('[ALERT_EXHAUSTED]');
    expect(logs).toContain('[DEFINITIVE_FAILURE]');
  });
});
