import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { Payment } from '../entities/payment.entity';
import { PaymentAttempt } from '../entities/payment-attempt.entity';
import { PaymentAttemptEnvironment } from '../enums/payment-attempt-environment.enum';
import { PaymentAttemptStatus } from '../enums/payment-attempt-status.enum';
import { PaymentProvider } from '../enums/payment-provider.enum';
import { WompiConfigService } from '../wompi/config/wompi-config.service';
import { WompiEnvironment } from '../wompi/config/wompi-env.validators';
import {
  assertPaymentAttemptEnvironmentMatch,
  assertValidPaymentAttemptTransition,
  CHARGEABLE_PAYMENT_ATTEMPT_STATUSES,
  PaymentAttemptConflictError,
  PaymentAttemptDomainError,
  PaymentAttemptDomainErrorCode,
  PaymentAttemptNotFoundError,
  sanitizePaymentAttemptFailureReason,
  validateWompiPaymentUrl,
} from '../wompi/domain/payment-attempt-state.policy';

export interface CreatePaymentAttemptInput {
  readonly paymentId: string;
  readonly provider?: PaymentProvider;
  readonly merchantReference: string;
  readonly expiresAt: Date;
  readonly environment: PaymentAttemptEnvironment;
  readonly expectedEnvironment?: PaymentAttemptEnvironment;
  readonly externalLinkId?: string | number | null;
  readonly paymentUrl?: string | null;
  readonly nextReconcileAt?: Date | null;
  readonly failureReason?: string | null;
}

export interface TransitionPaymentAttemptInput {
  readonly toStatus: PaymentAttemptStatus;
  readonly expectedEnvironment?: PaymentAttemptEnvironment;
  readonly externalLinkId?: string | number | null;
  readonly paymentUrl?: string | null;
  readonly expiresAt?: Date;
  readonly transactionId?: string | null;
  readonly authorizationCode?: string | null;
  readonly confirmedAt?: Date | null;
  readonly nextReconcileAt?: Date | null;
  readonly reconcileAttempts?: number;
  readonly failureReason?: string | null;
}

function normalizeOptionalLinkId(
  rawId?: string | number | null,
): string | null | undefined {
  if (rawId === undefined) return undefined;
  if (rawId === null) return null;
  const normalized = String(rawId).trim();
  if (!normalized) {
    throw new PaymentAttemptDomainError(
      PaymentAttemptDomainErrorCode.VALIDATION_ERROR,
      'externalLinkId no puede ser una cadena en blanco.',
    );
  }
  if (normalized.length > 100) {
    throw new PaymentAttemptDomainError(
      PaymentAttemptDomainErrorCode.VALIDATION_ERROR,
      'externalLinkId excede 100 caracteres.',
    );
  }
  return normalized;
}

function normalizeOptionalNonBlankString(
  rawValue: string | null | undefined,
  fieldName: string,
  maxLength: number,
): string | null | undefined {
  if (rawValue === undefined) return undefined;
  if (rawValue === null) return null;
  const trimmed = rawValue.trim();
  if (!trimmed) {
    throw new PaymentAttemptDomainError(
      PaymentAttemptDomainErrorCode.VALIDATION_ERROR,
      `${fieldName} no puede ser una cadena en blanco.`,
    );
  }
  if (trimmed.length > maxLength) {
    throw new PaymentAttemptDomainError(
      PaymentAttemptDomainErrorCode.VALIDATION_ERROR,
      `${fieldName} excede ${maxLength} caracteres.`,
    );
  }
  return trimmed;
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

  const code =
    typeof driverErr.code === 'string'
      ? driverErr.code
      : typeof errRecord.code === 'string'
        ? errRecord.code
        : undefined;
  const constraint =
    typeof driverErr.constraint === 'string'
      ? driverErr.constraint
      : typeof errRecord.constraint === 'string'
        ? errRecord.constraint
        : undefined;

  return { code, constraint };
}

function mapConstraintConflictMessage(constraint?: string): string {
  switch (constraint) {
    case 'UQ_payment_attempts_single_chargeable_per_payment':
      return 'Ya existe un intento de pago cobrable abierto para este pago.';
    case 'UQ_payment_attempts_merchant_reference':
      return 'La referencia comercial merchantReference ya fue utilizada en otro intento.';
    case 'UQ_payment_attempts_provider_transaction':
      return 'El transactionId bancario ya se encuentra asociado a otro intento del proveedor.';
    case 'UQ_payment_attempts_provider_env_external_link':
      return 'El externalLinkId del proveedor ya existe en este ambiente.';
    case 'UQ_payment_attempts_payment_attempt_number':
      return 'Conflicto de numeración concurrente de intento para el pago.';
    default:
      return 'Conflicto de unicidad al persistir PaymentAttempt.';
  }
}

@Injectable()
export class PaymentAttemptRepository {
  constructor(
    @InjectRepository(PaymentAttempt)
    private readonly attemptRepo: Repository<PaymentAttempt>,
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    @Optional()
    private readonly wompiConfigService?: WompiConfigService,
  ) {}

  public resolveConfiguredEnvironment(
    override?: PaymentAttemptEnvironment,
  ): PaymentAttemptEnvironment {
    if (override !== undefined) {
      return override;
    }
    if (this.wompiConfigService) {
      return this.wompiConfigService.getEnvironment() ===
        WompiEnvironment.PRODUCTION
        ? PaymentAttemptEnvironment.PRODUCTION
        : PaymentAttemptEnvironment.TEST;
    }
    return PaymentAttemptEnvironment.TEST;
  }

  private async runInTransaction<T>(
    manager: EntityManager | undefined,
    work: (txManager: EntityManager) => Promise<T>,
  ): Promise<T> {
    if (manager) {
      return work(manager);
    }
    return this.paymentRepo.manager.transaction(work);
  }

  private handlePersistenceError(error: unknown): never {
    if (error instanceof PaymentAttemptDomainError) {
      throw error;
    }
    const { code, constraint } = extractPgErrorMeta(error);
    if (code === '23505') {
      throw new PaymentAttemptConflictError(
        mapConstraintConflictMessage(constraint),
        constraint,
      );
    }
    throw error;
  }

  /**
   * Crea un nuevo intento de pago vinculado al `Payment` existente (1:N) bajo
   * bloqueo pesimista `FOR UPDATE` sobre `payments` + unicidad parcial en BD.
   */
  public async createAttempt(
    input: CreatePaymentAttemptInput,
    manager?: EntityManager,
  ): Promise<PaymentAttempt> {
    const expectedEnv = this.resolveConfiguredEnvironment(
      input.expectedEnvironment,
    );
    assertPaymentAttemptEnvironmentMatch(input.environment, expectedEnv);

    const merchantReference = normalizeOptionalNonBlankString(
      input.merchantReference,
      'merchantReference',
      100,
    );
    if (!merchantReference) {
      throw new PaymentAttemptDomainError(
        PaymentAttemptDomainErrorCode.VALIDATION_ERROR,
        'merchantReference es obligatorio.',
      );
    }

    if (
      !(input.expiresAt instanceof Date) ||
      Number.isNaN(input.expiresAt.getTime())
    ) {
      throw new PaymentAttemptDomainError(
        PaymentAttemptDomainErrorCode.VALIDATION_ERROR,
        'expiresAt debe ser una fecha válida.',
      );
    }

    const validatedUrl =
      input.paymentUrl !== undefined && input.paymentUrl !== null
        ? validateWompiPaymentUrl(input.paymentUrl)
        : input.paymentUrl ?? null;

    const normalizedLinkId =
      normalizeOptionalLinkId(input.externalLinkId) ?? null;
    const sanitizedFailure = sanitizePaymentAttemptFailureReason(
      input.failureReason,
    );
    const provider = input.provider ?? PaymentProvider.WOMPI;

    try {
      return await this.runInTransaction(manager, async (txManager) => {
        const payment = await txManager.findOne(Payment, {
          where: { id: input.paymentId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!payment) {
          throw new PaymentAttemptNotFoundError(
            `Pago con ID ${input.paymentId} no encontrado.`,
          );
        }

        const existingChargeable = await txManager.findOne(PaymentAttempt, {
          where: {
            paymentId: input.paymentId,
            status: In([...CHARGEABLE_PAYMENT_ATTEMPT_STATUSES]),
          },
        });
        if (existingChargeable) {
          throw new PaymentAttemptConflictError(
            mapConstraintConflictMessage(
              'UQ_payment_attempts_single_chargeable_per_payment',
            ),
            'UQ_payment_attempts_single_chargeable_per_payment',
          );
        }

        const maxRow = await txManager
          .createQueryBuilder(PaymentAttempt, 'pa')
          .select('COALESCE(MAX(pa.attemptNumber), 0)', 'maxAttemptNumber')
          .where('pa.paymentId = :paymentId', { paymentId: input.paymentId })
          .getRawOne<{ maxAttemptNumber?: string | number | null }>();

        const nextAttemptNumber =
          Number(maxRow?.maxAttemptNumber ?? 0) + 1;

        const attempt = txManager.create(PaymentAttempt, {
          paymentId: input.paymentId,
          provider,
          attemptNumber:
            Number.isFinite(nextAttemptNumber) && nextAttemptNumber >= 1
              ? nextAttemptNumber
              : 1,
          merchantReference,
          externalLinkId: normalizedLinkId,
          paymentUrl: validatedUrl,
          expiresAt: input.expiresAt,
          environment: input.environment,
          status: PaymentAttemptStatus.CREATING,
          nextReconcileAt: input.nextReconcileAt ?? null,
          reconcileAttempts: 0,
          failureReason: sanitizedFailure,
        });

        return await txManager.save(PaymentAttempt, attempt);
      });
    } catch (error) {
      this.handlePersistenceError(error);
    }
  }

  /**
   * Ejecuta una transición de estado autorizada sobre `PaymentAttempt` bajo bloqueo
   * pesimista, validando ambiente, `paymentUrl` HTTPS y unicidad externa.
   */
  public async transitionStatus(
    attemptId: string,
    input: TransitionPaymentAttemptInput,
    manager?: EntityManager,
  ): Promise<PaymentAttempt> {
    const expectedEnv = this.resolveConfiguredEnvironment(
      input.expectedEnvironment,
    );

    const validatedUrl =
      input.paymentUrl !== undefined && input.paymentUrl !== null
        ? validateWompiPaymentUrl(input.paymentUrl)
        : input.paymentUrl;

    const normalizedLinkId = normalizeOptionalLinkId(input.externalLinkId);
    const normalizedTxId = normalizeOptionalNonBlankString(
      input.transactionId,
      'transactionId',
      255,
    );
    const normalizedAuthCode = normalizeOptionalNonBlankString(
      input.authorizationCode,
      'authorizationCode',
      120,
    );

    if (
      input.reconcileAttempts !== undefined &&
      (!Number.isInteger(input.reconcileAttempts) ||
        input.reconcileAttempts < 0)
    ) {
      throw new PaymentAttemptDomainError(
        PaymentAttemptDomainErrorCode.VALIDATION_ERROR,
        'reconcileAttempts debe ser un entero mayor o igual a 0.',
      );
    }

    if (
      input.expiresAt !== undefined &&
      (!(input.expiresAt instanceof Date) ||
        Number.isNaN(input.expiresAt.getTime()))
    ) {
      throw new PaymentAttemptDomainError(
        PaymentAttemptDomainErrorCode.VALIDATION_ERROR,
        'expiresAt debe ser una fecha válida.',
      );
    }

    try {
      return await this.runInTransaction(manager, async (txManager) => {
        const attempt = await txManager.findOne(PaymentAttempt, {
          where: { id: attemptId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!attempt) {
          throw new PaymentAttemptNotFoundError(
            `PaymentAttempt con ID ${attemptId} no encontrado.`,
          );
        }

        assertPaymentAttemptEnvironmentMatch(attempt.environment, expectedEnv);
        assertValidPaymentAttemptTransition(attempt.status, input.toStatus);

        attempt.status = input.toStatus;

        if (normalizedLinkId !== undefined) {
          attempt.externalLinkId = normalizedLinkId;
        }
        if (validatedUrl !== undefined) {
          attempt.paymentUrl = validatedUrl;
        }
        if (input.expiresAt !== undefined) {
          attempt.expiresAt = input.expiresAt;
        }
        if (normalizedTxId !== undefined) {
          attempt.transactionId = normalizedTxId;
        }
        if (normalizedAuthCode !== undefined) {
          attempt.authorizationCode = normalizedAuthCode;
        }
        if (input.confirmedAt !== undefined) {
          attempt.confirmedAt = input.confirmedAt;
        }
        if (input.nextReconcileAt !== undefined) {
          attempt.nextReconcileAt = input.nextReconcileAt;
        }
        if (input.reconcileAttempts !== undefined) {
          attempt.reconcileAttempts = input.reconcileAttempts;
        }
        if (input.failureReason !== undefined) {
          attempt.failureReason = sanitizePaymentAttemptFailureReason(
            input.failureReason,
          );
        }

        return await txManager.save(PaymentAttempt, attempt);
      });
    } catch (error) {
      this.handlePersistenceError(error);
    }
  }

  public async findById(
    id: string,
    expectedEnvironment?: PaymentAttemptEnvironment,
    manager?: EntityManager,
  ): Promise<PaymentAttempt | null> {
    const expectedEnv = this.resolveConfiguredEnvironment(expectedEnvironment);
    const repo = manager
      ? manager.getRepository(PaymentAttempt)
      : this.attemptRepo;
    const attempt = await repo.findOne({ where: { id } });
    if (!attempt) {
      return null;
    }
    assertPaymentAttemptEnvironmentMatch(attempt.environment, expectedEnv);
    return attempt;
  }

  public async findByMerchantReference(
    merchantReference: string,
    expectedEnvironment?: PaymentAttemptEnvironment,
    manager?: EntityManager,
  ): Promise<PaymentAttempt | null> {
    const expectedEnv = this.resolveConfiguredEnvironment(expectedEnvironment);
    const repo = manager
      ? manager.getRepository(PaymentAttempt)
      : this.attemptRepo;
    const attempt = await repo.findOne({
      where: { merchantReference: merchantReference.trim() },
    });
    if (!attempt) {
      return null;
    }
    assertPaymentAttemptEnvironmentMatch(attempt.environment, expectedEnv);
    return attempt;
  }

  public async findByExternalLinkId(
    provider: PaymentProvider,
    externalLinkId: string | number,
    expectedEnvironment?: PaymentAttemptEnvironment,
    manager?: EntityManager,
  ): Promise<PaymentAttempt | null> {
    const expectedEnv = this.resolveConfiguredEnvironment(expectedEnvironment);
    const normalized = normalizeOptionalLinkId(externalLinkId);
    if (!normalized) {
      return null;
    }
    const repo = manager
      ? manager.getRepository(PaymentAttempt)
      : this.attemptRepo;
    const attempt = await repo.findOne({
      where: {
        provider,
        environment: expectedEnv,
        externalLinkId: normalized,
      },
    });
    if (!attempt) {
      return null;
    }
    assertPaymentAttemptEnvironmentMatch(attempt.environment, expectedEnv);
    return attempt;
  }

  public async findByTransactionId(
    provider: PaymentProvider,
    transactionId: string,
    expectedEnvironment?: PaymentAttemptEnvironment,
    manager?: EntityManager,
  ): Promise<PaymentAttempt | null> {
    const expectedEnv = this.resolveConfiguredEnvironment(expectedEnvironment);
    const trimmed = transactionId.trim();
    if (!trimmed) {
      return null;
    }
    const repo = manager
      ? manager.getRepository(PaymentAttempt)
      : this.attemptRepo;
    const attempt = await repo.findOne({
      where: { provider, transactionId: trimmed },
    });
    if (!attempt) {
      return null;
    }
    assertPaymentAttemptEnvironmentMatch(attempt.environment, expectedEnv);
    return attempt;
  }

  public async findByPaymentId(
    paymentId: string,
    expectedEnvironment?: PaymentAttemptEnvironment,
    manager?: EntityManager,
  ): Promise<PaymentAttempt[]> {
    const expectedEnv = this.resolveConfiguredEnvironment(expectedEnvironment);
    const repo = manager
      ? manager.getRepository(PaymentAttempt)
      : this.attemptRepo;
    return repo.find({
      where: {
        paymentId,
        environment: expectedEnv,
      },
      order: { attemptNumber: 'ASC' },
    });
  }

  public async findActiveChargeableByPaymentId(
    paymentId: string,
    expectedEnvironment?: PaymentAttemptEnvironment,
    manager?: EntityManager,
  ): Promise<PaymentAttempt | null> {
    const expectedEnv = this.resolveConfiguredEnvironment(expectedEnvironment);
    const repo = manager
      ? manager.getRepository(PaymentAttempt)
      : this.attemptRepo;
    const attempt = await repo.findOne({
      where: {
        paymentId,
        status: In([...CHARGEABLE_PAYMENT_ATTEMPT_STATUSES]),
      },
    });
    if (!attempt) {
      return null;
    }
    assertPaymentAttemptEnvironmentMatch(attempt.environment, expectedEnv);
    return attempt;
  }

  /**
   * Consulta por lotes para el conciliador (`BE-WOMPI-27`) alineada al índice parcial
   * `IDX_payment_attempts_status_next_reconcile`.
   */
  public async findPendingReconciliationBatch(
    now: Date,
    limit = 50,
    expectedEnvironment?: PaymentAttemptEnvironment,
    manager?: EntityManager,
  ): Promise<PaymentAttempt[]> {
    const expectedEnv = this.resolveConfiguredEnvironment(expectedEnvironment);
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
    const repo = manager
      ? manager.getRepository(PaymentAttempt)
      : this.attemptRepo;

    return repo
      .createQueryBuilder('attempt')
      .where('attempt.status IN (:...statuses)', {
        statuses: [...CHARGEABLE_PAYMENT_ATTEMPT_STATUSES],
      })
      .andWhere('attempt.environment = :environment', {
        environment: expectedEnv,
      })
      .andWhere(
        '(attempt.nextReconcileAt IS NULL OR attempt.nextReconcileAt <= :now)',
        { now },
      )
      .orderBy('attempt.nextReconcileAt', 'ASC', 'NULLS FIRST')
      .addOrderBy('attempt.createdAt', 'ASC')
      .take(safeLimit)
      .getMany();
  }

  public async scheduleReconciliationRetry(
    attemptId: string,
    input: {
      readonly reconcileAttempts: number;
      readonly nextReconcileAt: Date;
      readonly failureReason?: string | null;
      readonly expectedEnvironment?: PaymentAttemptEnvironment;
    },
    manager?: EntityManager,
  ): Promise<PaymentAttempt> {
    const expectedEnv = this.resolveConfiguredEnvironment(
      input.expectedEnvironment,
    );
    const sanitizedFailure = sanitizePaymentAttemptFailureReason(
      input.failureReason,
    );

    return this.runInTransaction(manager, async (txManager) => {
      const attempt = await txManager.findOne(PaymentAttempt, {
        where: { id: attemptId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!attempt) {
        throw new PaymentAttemptNotFoundError(
          `PaymentAttempt con ID ${attemptId} no encontrado.`,
        );
      }
      assertPaymentAttemptEnvironmentMatch(attempt.environment, expectedEnv);
      attempt.reconcileAttempts = input.reconcileAttempts;
      attempt.nextReconcileAt = input.nextReconcileAt;
      if (sanitizedFailure !== undefined) {
        attempt.failureReason = sanitizedFailure;
      }
      return txManager.save(PaymentAttempt, attempt);
    });
  }
}
