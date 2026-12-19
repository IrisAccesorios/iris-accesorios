import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Payment } from '../entities/payment.entity';
import { PaymentAttempt } from '../entities/payment-attempt.entity';
import { PaymentReceipt } from '../entities/payment-receipt.entity';
import { PaymentProvider } from '../enums/payment-provider.enum';
import { PaymentReceiptStatus } from '../enums/payment-receipt-status.enum';
import {
  assertReceiptMatchesPaymentAmount,
  PAYMENT_RECEIPT_CURRENCY_USD,
  PaymentReceiptConflictError,
  PaymentReceiptConsistencyError,
  PaymentReceiptDomainError,
  PaymentReceiptNotFoundError,
  PaymentReceiptValidationError,
  sanitizeReceiptLastError,
  validateReadyReceiptMetadata,
} from '../wompi/domain/payment-receipt-metadata.validator';

export interface CreatePendingReceiptInput {
  readonly paymentId: string;
  readonly orderId: string;
  readonly paymentAttemptId?: string | null;
  readonly provider?: PaymentProvider;
  readonly transactionId: string;
  readonly amount: string | number;
  readonly currency?: string;
  readonly authorizationCode?: string | null;
  readonly issuedAt?: Date | null;
  readonly nextAttemptAt?: Date | null;
}

export interface MarkPaymentReceiptReadyInput {
  readonly storageKey: string;
  readonly mimeType: string;
  readonly fileSize: number;
  readonly sha256: string;
  readonly storedAt: Date;
  readonly issuedAt?: Date | null;
  readonly authorizationCode?: string | null;
  readonly amount?: string | number;
  readonly currency?: string;
  readonly incrementAttemptCount?: boolean;
}

export interface MarkPaymentReceiptFailedInput {
  readonly errorMessage: string;
  readonly nextAttemptAt?: Date | null;
}

function normalizeRequiredString(
  value: string,
  fieldName: string,
  maxLength: number,
): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PaymentReceiptValidationError(
      `${fieldName} es obligatorio y no puede estar vacío.`,
    );
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new PaymentReceiptValidationError(
      `${fieldName} excede la longitud máxima de ${maxLength} caracteres.`,
    );
  }
  return trimmed;
}

function normalizeOptionalString(
  value: string | null | undefined,
  fieldName: string,
  maxLength: number,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw new PaymentReceiptValidationError(
      `${fieldName} excede la longitud máxima de ${maxLength} caracteres.`,
    );
  }
  return trimmed;
}

function validateOptionalDate(
  value: Date | null | undefined,
  fieldName: string,
): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new PaymentReceiptValidationError(
      `${fieldName} debe ser una fecha válida.`,
    );
  }
  return value;
}

function extractPgErrorMeta(error: unknown): {
  code?: string;
  constraint?: string;
} {
  if (!error || typeof error !== 'object') {
    return {};
  }
  const errRecord = error as Record<string, unknown>;
  const driverErr =
    errRecord.driverError && typeof errRecord.driverError === 'object'
      ? (errRecord.driverError as Record<string, unknown>)
      : errRecord;

  return {
    code:
      typeof driverErr.code === 'string'
        ? driverErr.code
        : typeof errRecord.code === 'string'
          ? errRecord.code
          : undefined,
    constraint:
      typeof driverErr.constraint === 'string'
        ? driverErr.constraint
        : typeof errRecord.constraint === 'string'
          ? errRecord.constraint
          : undefined,
  };
}

@Injectable()
export class PaymentReceiptRepository {
  constructor(
    @InjectRepository(PaymentReceipt)
    private readonly receiptRepo: Repository<PaymentReceipt>,
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
  ) {}

  private async runInTransaction<T>(
    manager: EntityManager | undefined,
    work: (txManager: EntityManager) => Promise<T>,
  ): Promise<T> {
    if (manager) {
      return work(manager);
    }
    return this.receiptRepo.manager.transaction(work);
  }

  private handlePersistenceError(error: unknown): never {
    if (error instanceof PaymentReceiptDomainError) {
      throw error;
    }
    const { code, constraint } = extractPgErrorMeta(error);
    if (code === '23505') {
      throw new PaymentReceiptConflictError(
        'Ya existe un comprobante registrado para esa combinación de proveedor y transactionId.',
        constraint ?? 'UQ_payment_receipts_provider_transaction',
      );
    }
    throw error;
  }

  /**
   * Crea un registro `PaymentReceipt` en estado `PENDING`, validando consistencia
   * `Order <-> Payment <-> PaymentAttempt`, unicidad `(provider, transactionId)`
   * y coincidencia exacta por centavos en `USD`.
   */
  public async createPendingReceipt(
    input: CreatePendingReceiptInput,
    manager?: EntityManager,
  ): Promise<PaymentReceipt> {
    const provider = input.provider ?? PaymentProvider.WOMPI;
    const transactionId = normalizeRequiredString(
      input.transactionId,
      'transactionId',
      255,
    );
    const authorizationCode =
      normalizeOptionalString(
        input.authorizationCode,
        'authorizationCode',
        120,
      ) ?? null;
    const issuedAt = validateOptionalDate(input.issuedAt, 'issuedAt') ?? null;
    const nextAttemptAt =
      validateOptionalDate(input.nextAttemptAt, 'nextAttemptAt') ?? null;
    const currency = (input.currency ?? PAYMENT_RECEIPT_CURRENCY_USD).trim();

    try {
      return await this.runInTransaction(manager, async (txManager) => {
        const payment = await txManager.findOne(Payment, {
          where: { id: input.paymentId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!payment) {
          throw new PaymentReceiptNotFoundError(
            `Pago con ID ${input.paymentId} no encontrado.`,
          );
        }

        if (payment.orderId !== input.orderId) {
          throw new PaymentReceiptConsistencyError(
            `Inconsistencia de pedido en comprobante: payment.orderId (${payment.orderId}) no coincide con orderId (${input.orderId}).`,
          );
        }

        if (input.paymentAttemptId) {
          const attempt = await txManager.findOne(PaymentAttempt, {
            where: { id: input.paymentAttemptId },
          });
          if (!attempt) {
            throw new PaymentReceiptNotFoundError(
              `PaymentAttempt con ID ${input.paymentAttemptId} no encontrado.`,
            );
          }
          if (attempt.paymentId !== payment.id) {
            throw new PaymentReceiptConsistencyError(
              `Inconsistencia de intento: paymentAttempt.paymentId (${attempt.paymentId}) no corresponde a paymentId (${payment.id}).`,
            );
          }
          if (
            attempt.transactionId &&
            attempt.transactionId !== transactionId
          ) {
            throw new PaymentReceiptConsistencyError(
              `Inconsistencia de transacción: paymentAttempt.transactionId difiere del transactionId del comprobante.`,
            );
          }
        }

        const normalizedAmount = assertReceiptMatchesPaymentAmount(
          input.amount,
          currency,
          payment.amount,
          payment.currency,
        );

        const existing = await txManager.findOne(PaymentReceipt, {
          where: { provider, transactionId },
        });
        if (existing) {
          throw new PaymentReceiptConflictError(
            'Ya existe un comprobante registrado para esa combinación de proveedor y transactionId.',
            'UQ_payment_receipts_provider_transaction',
          );
        }

        const receipt = txManager.create(PaymentReceipt, {
          paymentId: payment.id,
          orderId: payment.orderId,
          paymentAttemptId: input.paymentAttemptId ?? null,
          provider,
          transactionId,
          amount: normalizedAmount,
          currency: PAYMENT_RECEIPT_CURRENCY_USD,
          authorizationCode,
          issuedAt,
          storedAt: null,
          status: PaymentReceiptStatus.PENDING,
          storageKey: null,
          mimeType: null,
          fileSize: null,
          sha256: null,
          attemptCount: 0,
          nextAttemptAt,
          lastError: null,
        });

        return await txManager.save(PaymentReceipt, receipt);
      });
    } catch (error) {
      this.handlePersistenceError(error);
    }
  }

  /**
   * Marca el comprobante como `READY` solo si posee referencia privada completa
   * validada (`storageKey`, `mimeType`, `fileSize`, `sha256`, `storedAt`) y mantiene
   * consistencia exacta con `Payment`. Rechaza mutaciones si ya estaba `READY`.
   */
  public async markReady(
    receiptId: string,
    input: MarkPaymentReceiptReadyInput,
    manager?: EntityManager,
  ): Promise<PaymentReceipt> {
    const validatedMeta = validateReadyReceiptMetadata({
      storageKey: input.storageKey,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
      sha256: input.sha256,
      storedAt: input.storedAt,
    });
    const issuedAt = validateOptionalDate(input.issuedAt, 'issuedAt');
    const authorizationCode = normalizeOptionalString(
      input.authorizationCode,
      'authorizationCode',
      120,
    );

    try {
      return await this.runInTransaction(manager, async (txManager) => {
        const receipt = await txManager.findOne(PaymentReceipt, {
          where: { id: receiptId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!receipt) {
          throw new PaymentReceiptNotFoundError(
            `Comprobante con ID ${receiptId} no encontrado.`,
          );
        }

        if (receipt.status === PaymentReceiptStatus.READY) {
          throw new PaymentReceiptConflictError(
            'La evidencia del comprobante ya está en estado READY y es inmutable.',
          );
        }

        const payment = await txManager.findOne(Payment, {
          where: { id: receipt.paymentId },
        });
        if (!payment) {
          throw new PaymentReceiptNotFoundError(
            `Pago asociado ${receipt.paymentId} no encontrado.`,
          );
        }

        if (payment.orderId !== receipt.orderId) {
          throw new PaymentReceiptConsistencyError(
            'Inconsistencia entre Payment.orderId y PaymentReceipt.orderId.',
          );
        }

        assertReceiptMatchesPaymentAmount(
          input.amount ?? receipt.amount,
          input.currency ?? receipt.currency,
          payment.amount,
          payment.currency,
        );

        receipt.status = PaymentReceiptStatus.READY;
        receipt.storageKey = validatedMeta.storageKey;
        receipt.mimeType = validatedMeta.mimeType;
        receipt.fileSize = validatedMeta.fileSize;
        receipt.sha256 = validatedMeta.sha256;
        receipt.storedAt = validatedMeta.storedAt;
        receipt.nextAttemptAt = null;
        receipt.lastError = null;

        if (issuedAt !== undefined) {
          receipt.issuedAt = issuedAt;
        }
        if (authorizationCode !== undefined) {
          receipt.authorizationCode = authorizationCode;
        }
        if (input.incrementAttemptCount !== false) {
          receipt.attemptCount = (receipt.attemptCount ?? 0) + 1;
        }

        return await txManager.save(PaymentReceipt, receipt);
      });
    } catch (error) {
      this.handlePersistenceError(error);
    }
  }

  /**
   * Registra un fallo recuperable en `FAILED`, incrementa `attemptCount`, programa
   * `nextAttemptAt` y sanitiza `lastError` sin tokens, URLs firmadas ni PII.
   */
  public async markFailed(
    receiptId: string,
    input: MarkPaymentReceiptFailedInput,
    manager?: EntityManager,
  ): Promise<PaymentReceipt> {
    const nextAttemptAt =
      validateOptionalDate(input.nextAttemptAt, 'nextAttemptAt') ?? null;

    try {
      return await this.runInTransaction(manager, async (txManager) => {
        const receipt = await txManager.findOne(PaymentReceipt, {
          where: { id: receiptId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!receipt) {
          throw new PaymentReceiptNotFoundError(
            `Comprobante con ID ${receiptId} no encontrado.`,
          );
        }

        if (receipt.status === PaymentReceiptStatus.READY) {
          throw new PaymentReceiptConflictError(
            'No se puede degradar a FAILED un comprobante que ya está READY.',
          );
        }

        receipt.status = PaymentReceiptStatus.FAILED;
        receipt.attemptCount = (receipt.attemptCount ?? 0) + 1;
        receipt.nextAttemptAt = nextAttemptAt;
        receipt.lastError = sanitizeReceiptLastError(input.errorMessage);

        return await txManager.save(PaymentReceipt, receipt);
      });
    } catch (error) {
      this.handlePersistenceError(error);
    }
  }

  public async findById(
    id: string,
    manager?: EntityManager,
  ): Promise<PaymentReceipt | null> {
    const repo = manager
      ? manager.getRepository(PaymentReceipt)
      : this.receiptRepo;
    return repo.findOne({ where: { id } });
  }

  public async findByProviderAndTransactionId(
    provider: PaymentProvider,
    transactionId: string,
    manager?: EntityManager,
  ): Promise<PaymentReceipt | null> {
    const trimmed = transactionId.trim();
    if (!trimmed) return null;
    const repo = manager
      ? manager.getRepository(PaymentReceipt)
      : this.receiptRepo;
    return repo.findOne({ where: { provider, transactionId: trimmed } });
  }

  public async findByOrderId(
    orderId: string,
    manager?: EntityManager,
  ): Promise<PaymentReceipt[]> {
    const repo = manager
      ? manager.getRepository(PaymentReceipt)
      : this.receiptRepo;
    return repo.find({
      where: { orderId },
      order: { createdAt: 'DESC' },
    });
  }

  public async findByPaymentId(
    paymentId: string,
    manager?: EntityManager,
  ): Promise<PaymentReceipt[]> {
    const repo = manager
      ? manager.getRepository(PaymentReceipt)
      : this.receiptRepo;
    return repo.find({
      where: { paymentId },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Consulta indexada de comprobantes en estado `PENDING` o `FAILED` listos para
   * reintento de recuperación, alineada a `IDX_payment_receipts_pending_recovery`.
   */
  public async findPendingRecoveryBatch(
    now: Date,
    limit = 50,
    manager?: EntityManager,
  ): Promise<PaymentReceipt[]> {
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
    const repo = manager
      ? manager.getRepository(PaymentReceipt)
      : this.receiptRepo;

    return repo
      .createQueryBuilder('receipt')
      .where('receipt.status IN (:...statuses)', {
        statuses: [PaymentReceiptStatus.PENDING, PaymentReceiptStatus.FAILED],
      })
      .andWhere(
        '(receipt.nextAttemptAt IS NULL OR receipt.nextAttemptAt <= :now)',
        { now },
      )
      .orderBy('receipt.nextAttemptAt', 'ASC', 'NULLS FIRST')
      .addOrderBy('receipt.createdAt', 'ASC')
      .take(safeLimit)
      .getMany();
  }
}
