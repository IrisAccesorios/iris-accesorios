import * as net from 'net';
import { PaymentAttemptEnvironment } from '../../enums/payment-attempt-environment.enum';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { sanitizeWompiLogString } from '../http/wompi-log-sanitizer.util';

export const CHARGEABLE_PAYMENT_ATTEMPT_STATUSES: readonly PaymentAttemptStatus[] =
  Object.freeze([
    PaymentAttemptStatus.CREATING,
    PaymentAttemptStatus.ACTIVE,
    PaymentAttemptStatus.UNKNOWN,
  ]);

export const TERMINAL_PAYMENT_ATTEMPT_STATUSES: readonly PaymentAttemptStatus[] =
  Object.freeze([
    PaymentAttemptStatus.APPROVED,
    PaymentAttemptStatus.FAILED,
    PaymentAttemptStatus.EXPIRED,
    PaymentAttemptStatus.DISABLED,
  ]);

export const CHARGEABLE_PAYMENT_ATTEMPT_STATUS_SET: ReadonlySet<PaymentAttemptStatus> =
  new Set(CHARGEABLE_PAYMENT_ATTEMPT_STATUSES);

export const TERMINAL_PAYMENT_ATTEMPT_STATUS_SET: ReadonlySet<PaymentAttemptStatus> =
  new Set(TERMINAL_PAYMENT_ATTEMPT_STATUSES);

/**
 * Mapa estricto de transiciones autorizadas para `PaymentAttempt`.
 * Los estados terminales (APPROVED, FAILED, EXPIRED, DISABLED) no admiten salida.
 */
export const PAYMENT_ATTEMPT_ALLOWED_TRANSITIONS: Readonly<
  Record<PaymentAttemptStatus, readonly PaymentAttemptStatus[]>
> = Object.freeze({
  [PaymentAttemptStatus.CREATING]: Object.freeze([
    PaymentAttemptStatus.ACTIVE,
    PaymentAttemptStatus.UNKNOWN,
    PaymentAttemptStatus.FAILED,
  ]),
  [PaymentAttemptStatus.ACTIVE]: Object.freeze([
    PaymentAttemptStatus.APPROVED,
    PaymentAttemptStatus.FAILED,
    PaymentAttemptStatus.EXPIRED,
    PaymentAttemptStatus.DISABLED,
    PaymentAttemptStatus.UNKNOWN,
  ]),
  [PaymentAttemptStatus.UNKNOWN]: Object.freeze([
    PaymentAttemptStatus.ACTIVE,
    PaymentAttemptStatus.APPROVED,
    PaymentAttemptStatus.FAILED,
    PaymentAttemptStatus.EXPIRED,
    PaymentAttemptStatus.DISABLED,
  ]),
  [PaymentAttemptStatus.APPROVED]: Object.freeze([]),
  [PaymentAttemptStatus.FAILED]: Object.freeze([]),
  [PaymentAttemptStatus.EXPIRED]: Object.freeze([]),
  [PaymentAttemptStatus.DISABLED]: Object.freeze([]),
});

export const WOMPI_OFFICIAL_PAYMENT_URL_HOSTS: readonly string[] =
  Object.freeze([
    'lk.wompi.sv',
    'pagos.wompi.sv',
    'checkout.wompi.sv',
    'wompi.sv',
    'api.wompi.sv',
    'sandbox.api.wompi.sv',
    'sandbox.wompi.sv',
    'sandbox.pagos.wompi.sv',
    'sandbox.lk.wompi.sv',
  ]);

export const PAYMENT_ATTEMPT_URL_MAX_LENGTH = 1000;
export const PAYMENT_ATTEMPT_FAILURE_REASON_MAX_LENGTH = 500;

export enum PaymentAttemptDomainErrorCode {
  INVALID_TRANSITION = 'PAYMENT_ATTEMPT_INVALID_TRANSITION',
  INVALID_PAYMENT_URL = 'PAYMENT_ATTEMPT_INVALID_URL',
  ENVIRONMENT_MISMATCH = 'PAYMENT_ATTEMPT_ENVIRONMENT_MISMATCH',
  CONFLICT = 'PAYMENT_ATTEMPT_CONFLICT',
  NOT_FOUND = 'PAYMENT_ATTEMPT_NOT_FOUND',
  VALIDATION_ERROR = 'PAYMENT_ATTEMPT_VALIDATION_ERROR',
}

export class PaymentAttemptDomainError extends Error {
  constructor(
    public readonly code: PaymentAttemptDomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidPaymentAttemptTransitionError extends PaymentAttemptDomainError {
  constructor(
    public readonly fromStatus: PaymentAttemptStatus,
    public readonly toStatus: PaymentAttemptStatus,
  ) {
    super(
      PaymentAttemptDomainErrorCode.INVALID_TRANSITION,
      `Transición de estado no autorizada para PaymentAttempt: ${fromStatus} -> ${toStatus}`,
    );
  }
}

export class InvalidPaymentAttemptUrlError extends PaymentAttemptDomainError {
  constructor(message: string) {
    super(PaymentAttemptDomainErrorCode.INVALID_PAYMENT_URL, message);
  }
}

export class PaymentAttemptEnvironmentMismatchError extends PaymentAttemptDomainError {
  constructor(
    public readonly actualEnvironment: PaymentAttemptEnvironment,
    public readonly expectedEnvironment: PaymentAttemptEnvironment,
  ) {
    super(
      PaymentAttemptDomainErrorCode.ENVIRONMENT_MISMATCH,
      `Aislamiento de ambiente violado en PaymentAttempt: intento en "${actualEnvironment}" incompatible con ambiente configurado "${expectedEnvironment}"`,
    );
  }
}

export class PaymentAttemptConflictError extends PaymentAttemptDomainError {
  constructor(
    message: string,
    public readonly constraintName?: string,
  ) {
    super(PaymentAttemptDomainErrorCode.CONFLICT, message);
  }
}

export class PaymentAttemptNotFoundError extends PaymentAttemptDomainError {
  constructor(message: string) {
    super(PaymentAttemptDomainErrorCode.NOT_FOUND, message);
  }
}

export function isChargeablePaymentAttemptStatus(
  status: PaymentAttemptStatus,
): boolean {
  return CHARGEABLE_PAYMENT_ATTEMPT_STATUS_SET.has(status);
}

export function isTerminalPaymentAttemptStatus(
  status: PaymentAttemptStatus,
): boolean {
  return TERMINAL_PAYMENT_ATTEMPT_STATUS_SET.has(status);
}

export function getAllowedPaymentAttemptTransitions(
  status: PaymentAttemptStatus,
): readonly PaymentAttemptStatus[] {
  return PAYMENT_ATTEMPT_ALLOWED_TRANSITIONS[status] ?? [];
}

export function canTransitionPaymentAttemptStatus(
  fromStatus: PaymentAttemptStatus,
  toStatus: PaymentAttemptStatus,
): boolean {
  return getAllowedPaymentAttemptTransitions(fromStatus).includes(toStatus);
}

export function assertValidPaymentAttemptTransition(
  fromStatus: PaymentAttemptStatus,
  toStatus: PaymentAttemptStatus,
): void {
  if (!canTransitionPaymentAttemptStatus(fromStatus, toStatus)) {
    throw new InvalidPaymentAttemptTransitionError(fromStatus, toStatus);
  }
}

export function assertPaymentAttemptEnvironmentMatch(
  actual: PaymentAttemptEnvironment,
  expected: PaymentAttemptEnvironment,
): void {
  if (actual !== expected) {
    throw new PaymentAttemptEnvironmentMismatchError(actual, expected);
  }
}

/**
 * Valida estrictamente la URL de pago antes de persistir en `payment_attempts`.
 * Solo permite esquema `https://` hacia hosts oficiales de Wompi El Salvador,
 * sin credenciales embebidas ni direcciones IP.
 */
export function validateWompiPaymentUrl(rawUrl: string): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new InvalidPaymentAttemptUrlError(
      'paymentUrl debe ser una URL HTTPS no vacía.',
    );
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length > PAYMENT_ATTEMPT_URL_MAX_LENGTH) {
    throw new InvalidPaymentAttemptUrlError(
      `paymentUrl excede la longitud máxima de ${PAYMENT_ATTEMPT_URL_MAX_LENGTH} caracteres.`,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InvalidPaymentAttemptUrlError(
      'paymentUrl no tiene un formato de URL válido.',
    );
  }

  if (parsed.username || parsed.password) {
    throw new InvalidPaymentAttemptUrlError(
      'paymentUrl no puede contener credenciales embebidas.',
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new InvalidPaymentAttemptUrlError(
      'paymentUrl debe usar estrictamente protocolo https://.',
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || net.isIP(hostname) !== 0) {
    throw new InvalidPaymentAttemptUrlError(
      'paymentUrl no permite direcciones IP; debe apuntar a un host oficial de Wompi.',
    );
  }

  if (!WOMPI_OFFICIAL_PAYMENT_URL_HOSTS.includes(hostname)) {
    throw new InvalidPaymentAttemptUrlError(
      `paymentUrl apunta a un host no autorizado (${hostname}).`,
    );
  }

  return parsed.toString();
}

export function sanitizePaymentAttemptFailureReason(
  rawReason?: string | null,
): string | null {
  if (rawReason === undefined || rawReason === null) {
    return null;
  }
  const trimmed = String(rawReason).trim();
  if (!trimmed) {
    return null;
  }
  const sanitized = sanitizeWompiLogString(trimmed);
  return sanitized.slice(0, PAYMENT_ATTEMPT_FAILURE_REASON_MAX_LENGTH);
}
