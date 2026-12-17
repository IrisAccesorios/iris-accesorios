import { Logger } from '@nestjs/common';
import { Payment } from '../../entities/payment.entity';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentReceiptStatus } from '../../enums/payment-receipt-status.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { WompiDomainException } from '../domain/wompi-domain-errors';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { WompiReceiptWorkerService } from './wompi-receipt-worker.service';

describe('WompiReceiptWorkerService (BE-WOMPI-33)', () => {
  const now = new Date('2026-12-16T23:30:00.000Z');
  const samplePdf = Buffer.from('%PDF-1.4\nReceiptWorker\n%%EOF', 'utf8');

  const basePayload = {
    orderId: 'ord-1',
    paymentId: 'pay-1',
    paymentAttemptId: 'att-1',
    transactionId: 'tx-worker-1',
    authorizationCode: 'AUTH-W1',
    amountCents: 4400,
    currency: 'USD' as const,
    verifiedAt: now.toISOString(),
  };

  const makeDeps = (overrides?: {
    paymentStatus?: PaymentStatus;
    receipt?: any;
  }) => {
    const payment: any = {
      id: 'pay-1',
      orderId: 'ord-1',
      status: overrides?.paymentStatus ?? PaymentStatus.APPROVED,
    };
    const receipt: any = overrides?.receipt ?? {
      id: 'rec-1',
      provider: PaymentProvider.WOMPI,
      transactionId: 'tx-worker-1',
      paymentId: 'pay-1',
      orderId: 'ord-1',
      status: PaymentReceiptStatus.PENDING,
      attemptCount: 0,
      nextAttemptAt: null,
      storageKey: null,
      issuedAt: now,
    };

    const receiptRepo: any = {
      findByProviderAndTransactionId: jest.fn().mockResolvedValue(null),
      createPendingReceipt: jest.fn().mockResolvedValue(receipt),
      findById: jest.fn().mockResolvedValue(receipt),
      markFailed: jest
        .fn()
        .mockImplementation(async (_id: string, input: any) => {
          receipt.status = PaymentReceiptStatus.FAILED;
          receipt.attemptCount += 1;
          receipt.nextAttemptAt = input.nextAttemptAt;
          receipt.lastError = input.errorMessage;
          return receipt;
        }),
      findPendingRecoveryBatch: jest.fn().mockResolvedValue([receipt]),
    };

    const receiptRetrieval: any = {
      fetchVerifiedReceipt: jest.fn().mockResolvedValue({
        file: {
          content: samplePdf,
          contentType: 'application/pdf',
          byteLength: samplePdf.byteLength,
        },
        metadata: {
          transactionId: 'tx-worker-1',
          authorizationCode: 'AUTH-W1',
          issuedAt: now,
          mimeType: 'application/pdf',
          fileSize: samplePdf.byteLength,
          sha256: 'a'.repeat(64),
        },
      }),
    };

    const receiptStorage: any = {
      storeAndPersistReceipt: jest.fn().mockImplementation(async () => {
        receipt.status = PaymentReceiptStatus.READY;
        receipt.storageKey =
          'private/wompi-receipts/test/wompi/tx-worker-1.pdf';
        return {
          storageKey: receipt.storageKey,
          mimeType: 'application/pdf',
          fileSize: samplePdf.byteLength,
          sha256: 'a'.repeat(64),
          reconciledFromExistingObject: false,
        };
      }),
    };

    const dataSource: any = {
      query: jest.fn().mockResolvedValue([{ locked: true }]),
      manager: {
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Payment) return payment;
          return null;
        }),
      },
    };

    const worker = new WompiReceiptWorkerService(
      receiptRepo,
      receiptRetrieval,
      receiptStorage,
      dataSource,
    );

    return {
      worker,
      payment,
      receipt,
      receiptRepo,
      receiptRetrieval,
      receiptStorage,
      dataSource,
    };
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rechaza si el pago sigue PENDING y no duplica registros ante evento Outbox repetido', async () => {
    const pendingDeps = makeDeps({ paymentStatus: PaymentStatus.PENDING });
    await expect(
      pendingDeps.worker.handleApprovedOutboxEvent(basePayload),
    ).rejects.toThrow(WompiDomainException);
    expect(pendingDeps.receiptRepo.createPendingReceipt).not.toHaveBeenCalled();

    const approvedDeps = makeDeps({ paymentStatus: PaymentStatus.APPROVED });
    // Primera ejecución crea PENDING y lo lleva a READY
    const r1 = await approvedDeps.worker.handleApprovedOutboxEvent(basePayload);
    expect(r1.status).toBe(PaymentReceiptStatus.READY);
    expect(approvedDeps.receiptRepo.createPendingReceipt).toHaveBeenCalledTimes(
      1,
    );

    // Evento Outbox repetido encuentra el receipt READY -> no vuelve a descargar ni crear
    approvedDeps.receiptRepo.findByProviderAndTransactionId.mockResolvedValueOnce(
      approvedDeps.receipt,
    );
    const r2 = await approvedDeps.worker.handleApprovedOutboxEvent(basePayload);
    expect(r2.status).toBe(PaymentReceiptStatus.READY);
    expect(approvedDeps.receiptRepo.createPendingReceipt).toHaveBeenCalledTimes(
      1,
    );
    expect(
      approvedDeps.receiptRetrieval.fetchVerifiedReceipt,
    ).toHaveBeenCalledTimes(1);
  });

  it('dos workers concurrentes con lease/advisory lock: solo uno descarga y sube', async () => {
    const { worker, receiptRetrieval, dataSource } = makeDeps();

    let holdResolve!: () => void;
    const hold = new Promise<void>((r) => {
      holdResolve = r;
    });
    receiptRetrieval.fetchVerifiedReceipt.mockImplementationOnce(async () => {
      await hold;
      return {
        file: {
          content: samplePdf,
          contentType: 'application/pdf',
          byteLength: samplePdf.byteLength,
        },
        metadata: {
          transactionId: 'tx-worker-1',
          authorizationCode: 'AUTH-W1',
          issuedAt: now,
          mimeType: 'application/pdf',
          fileSize: samplePdf.byteLength,
          sha256: 'a'.repeat(64),
        },
      };
    });

    // Segunda instancia recibe locked=false
    const worker2 = new WompiReceiptWorkerService(
      { findById: jest.fn() } as any,
      receiptRetrieval,
      {} as any,
      { query: jest.fn().mockResolvedValueOnce([{ locked: false }]) } as any,
    );

    const p1 = worker.processReceiptById('rec-1', { now });
    const r2 = await worker2.processReceiptById('rec-1', { now });
    holdResolve();
    const r1 = await p1;

    expect(r2.skippedDueToLease).toBe(true);
    expect(r1.status).toBe(PaymentReceiptStatus.READY);
    expect(receiptRetrieval.fetchVerifiedReceipt).toHaveBeenCalledTimes(1);
    expect(dataSource.query).toHaveBeenCalled();
  });

  it('ante 404/429/5xx o fallo S3 aplica backoff, marca FAILED recuperable al agotar intentos sin revertir Payment APPROVED', async () => {
    const { worker, payment, receipt, receiptRepo, receiptRetrieval } =
      makeDeps();
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    receiptRetrieval.fetchVerifiedReceipt.mockRejectedValue(
      new WompiApiError(WompiApiErrorCode.WOMPI_NOT_FOUND, '404 temporal', {
        httpStatus: 404,
        retryable: true,
        ambiguous: false,
      }),
    );

    // Intento 1 -> programa backoff
    const res1 = await worker.processReceiptById('rec-1', {
      maxAttempts: 2,
      baseBackoffMs: 15_000,
      now,
    });
    expect(res1.status).toBe(PaymentReceiptStatus.FAILED);
    expect(receipt.nextAttemptAt).toEqual(new Date(now.getTime() + 15_000));
    expect(payment.status).toBe(PaymentStatus.APPROVED);

    // Intento 2 (agota maxAttempts=2) -> FAILED recuperable con nextAttemptAt=null y alerta, Payment sigue APPROVED
    const res2 = await worker.processReceiptById('rec-1', {
      maxAttempts: 2,
      baseBackoffMs: 15_000,
      now,
    });
    expect(res2.status).toBe(PaymentReceiptStatus.FAILED);
    expect(receiptRepo.markFailed).toHaveBeenLastCalledWith(
      'rec-1',
      expect.objectContaining({ nextAttemptAt: null }),
    );
    expect(payment.status).toBe(PaymentStatus.APPROVED);
    expect(errorSpy.mock.calls.map((c) => String(c[0])).join('\n')).toContain(
      '[ALERT_RECEIPT_EXHAUSTED]',
    );
  });

  it('reprocessReceiptForAdmin reprocesa idempotentemente un comprobante FAILED sin generar nuevo cobro', async () => {
    const { worker, receipt, receiptRetrieval, receiptStorage } = makeDeps();
    receipt.status = PaymentReceiptStatus.FAILED;

    const r1 = await worker.reprocessReceiptForAdmin('rec-1');
    expect(r1.status).toBe(PaymentReceiptStatus.READY);
    expect(receiptStorage.storeAndPersistReceipt).toHaveBeenCalledTimes(1);

    // Segundo reproceso ya estando READY -> idempotente
    const r2 = await worker.reprocessReceiptForAdmin('rec-1');
    expect(r2.status).toBe(PaymentReceiptStatus.READY);
    expect(receiptRetrieval.fetchVerifiedReceipt).toHaveBeenCalledTimes(1);
  });
});
