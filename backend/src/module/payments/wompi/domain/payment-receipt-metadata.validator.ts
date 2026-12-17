import { sanitizeWompiLogString } from '../http/wompi-log-sanitizer.util';

export const PAYMENT_RECEIPT_CURRENCY_USD = 'USD';
export const PAYMENT_RECEIPT_PRIVATE_PREFIX = 'private/wompi-receipts/';
export const PAYMENT_RECEIPT_STORAGE_KEY_MAX_LENGTH = 512;
export const PAYMENT_RECEIPT_MIME_TYPE_MAX_LENGTH = 120;
export const PAYMENT_RECEIPT_MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const PAYMENT_RECEIPT_LAST_ERROR_MAX_LENGTH = 500;

const STRICT_MIME_TYPE_REGEX = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i;
const DISALLOWED_RECEIPT_MIME_TYPES: ReadonlySet<string> = new Set([
  'text/html',
  'application/xhtml+xml',
  'text/javascript',
  'application/javascript',
  'image/svg+xml',
]);
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
const URL_SCHEME_REGEX = /^[a-z][a-z0-9+.-]*:\/\//i;
const DECIMAL_MONEY_REGEX = /^\d+(?:\.\d{1,2})?$/;

export enum PaymentReceiptDomainErrorCode {
  VALIDATION_ERROR = 'PAYMENT_RECEIPT_VALIDATION_ERROR',
  CONSISTENCY_ERROR = 'PAYMENT_RECEIPT_CONSISTENCY_ERROR',
  AMOUNT_MISMATCH = 'PAYMENT_RECEIPT_AMOUNT_MISMATCH',
  CONFLICT = 'PAYMENT_RECEIPT_CONFLICT',
  NOT_FOUND = 'PAYMENT_RECEIPT_NOT_FOUND',
  READY_INVARIANT_VIOLATION = 'PAYMENT_RECEIPT_READY_INVARIANT_VIOLATION',
}

export class PaymentReceiptDomainError extends Error {
  constructor(
    public readonly code: PaymentReceiptDomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class PaymentReceiptValidationError extends PaymentReceiptDomainError {
  constructor(message: string) {
    super(PaymentReceiptDomainErrorCode.VALIDATION_ERROR, message);
  }
}

export class PaymentReceiptConsistencyError extends PaymentReceiptDomainError {
  constructor(message: string) {
    super(PaymentReceiptDomainErrorCode.CONSISTENCY_ERROR, message);
  }
}

export class PaymentReceiptAmountMismatchError extends PaymentReceiptDomainError {
  constructor(message: string) {
    super(PaymentReceiptDomainErrorCode.AMOUNT_MISMATCH, message);
  }
}

export class PaymentReceiptConflictError extends PaymentReceiptDomainError {
  constructor(
    message: string,
    public readonly constraintName?: string,
  ) {
    super(PaymentReceiptDomainErrorCode.CONFLICT, message);
  }
}

export class PaymentReceiptNotFoundError extends PaymentReceiptDomainError {
  constructor(message: string) {
    super(PaymentReceiptDomainErrorCode.NOT_FOUND, message);
  }
}

export class PaymentReceiptReadyInvariantError extends PaymentReceiptDomainError {
  constructor(message: string) {
    super(PaymentReceiptDomainErrorCode.READY_INVARIANT_VIOLATION, message);
  }
}

/**
 * Valida estrictamente la clave privada en S3 (`storageKey`).
 * Prohíbe URLs absolutas, URLs firmadas (`X-Amz-Signature`, query strings),
 * path traversal (`..`), barras invertidas y exige el prefijo privado.
 */
export function validateReceiptStorageKey(rawKey: string): string {
  if (typeof rawKey !== 'string' || !rawKey.trim()) {
    throw new PaymentReceiptValidationError(
      'storageKey debe ser una clave de objeto no vacía.',
    );
  }

  const trimmed = rawKey.trim();
  if (trimmed.length > PAYMENT_RECEIPT_STORAGE_KEY_MAX_LENGTH) {
    throw new PaymentReceiptValidationError(
      `storageKey excede la longitud máxima de ${PAYMENT_RECEIPT_STORAGE_KEY_MAX_LENGTH} caracteres.`,
    );
  }

  if (
    URL_SCHEME_REGEX.test(trimmed) ||
    /^https?:/i.test(trimmed) ||
    trimmed.startsWith('/')
  ) {
    throw new PaymentReceiptValidationError(
      'storageKey no puede ser una URL ni comenzar con "/". Debe ser una clave privada relativa.',
    );
  }

  const hasControlChars = [...trimmed].some((ch) => {
    const code = ch.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });
  if (
    hasControlChars ||
    /[\\?#]/.test(trimmed) ||
    /(X-Amz-Signature|X-Amz-Credential|Signature=|AWSAccessKeyId|Expires=)/i.test(
      trimmed,
    )
  ) {
    throw new PaymentReceiptValidationError(
      'storageKey contiene caracteres prohibidos o parámetros de URL firmada.',
    );
  }

  const segments = trimmed.split('/');
  if (segments.some((part) => !part || part === '.' || part === '..')) {
    throw new PaymentReceiptValidationError(
      'storageKey contiene segmentos inválidos o path traversal ("..").',
    );
  }

  if (
    !trimmed.startsWith(PAYMENT_RECEIPT_PRIVATE_PREFIX) ||
    segments.length < 3
  ) {
    throw new PaymentReceiptValidationError(
      `storageKey debe pertenecer al prefijo privado "${PAYMENT_RECEIPT_PRIVATE_PREFIX}".`,
    );
  }

  return trimmed;
}

/**
 * Valida formato MIME estricto `tipo/subtipo` (agnóstico al formato final de Wompi)
 * y rechaza páginas HTML o scripts que suelen indicar respuestas de error.
 */
export function validateReceiptMimeType(rawMime: string): string {
  if (typeof rawMime !== 'string' || !rawMime.trim()) {
    throw new PaymentReceiptValidationError(
      'mimeType es obligatorio y debe tener formato tipo/subtipo.',
    );
  }

  const normalized = rawMime.trim().toLowerCase();
  if (normalized.length > PAYMENT_RECEIPT_MIME_TYPE_MAX_LENGTH) {
    throw new PaymentReceiptValidationError(
      `mimeType excede ${PAYMENT_RECEIPT_MIME_TYPE_MAX_LENGTH} caracteres.`,
    );
  }

  if (!STRICT_MIME_TYPE_REGEX.test(normalized)) {
    throw new PaymentReceiptValidationError(
      'mimeType debe seguir el formato estricto tipo/subtipo sin parámetros.',
    );
  }

  if (DISALLOWED_RECEIPT_MIME_TYPES.has(normalized)) {
    throw new PaymentReceiptValidationError(
      `mimeType "${normalized}" no está permitido para evidencia financiera.`,
    );
  }

  return normalized;
}

export function validateReceiptFileSize(rawSize: number): number {
  if (
    typeof rawSize !== 'number' ||
    !Number.isInteger(rawSize) ||
    rawSize <= 0
  ) {
    throw new PaymentReceiptValidationError(
      'fileSize debe ser un entero estrictamente positivo en bytes.',
    );
  }

  if (rawSize > PAYMENT_RECEIPT_MAX_FILE_SIZE_BYTES) {
    throw new PaymentReceiptValidationError(
      `fileSize excede el límite máximo permitido de ${PAYMENT_RECEIPT_MAX_FILE_SIZE_BYTES} bytes.`,
    );
  }

  return rawSize;
}

export function validateReceiptSha256(rawHash: string): string {
  if (typeof rawHash !== 'string' || !rawHash.trim()) {
    throw new PaymentReceiptValidationError(
      'sha256 es obligatorio y debe tener 64 caracteres hexadecimales.',
    );
  }

  const normalized = rawHash.trim().toLowerCase();
  if (!SHA256_HEX_REGEX.test(normalized)) {
    throw new PaymentReceiptValidationError(
      'sha256 debe ser una cadena hexadecimal válida de 64 caracteres.',
    );
  }

  return normalized;
}

/**
 * Convierte un monto monetario positivo a centavos enteros exactos para evitar
 * imprecisiones de punto flotante en comparaciones de evidencia financiera.
 */
export function parseMoneyToExactCents(
  rawAmount: string | number,
  fieldName = 'amount',
): number {
  const rawStr =
    typeof rawAmount === 'number'
      ? Number.isFinite(rawAmount)
        ? rawAmount.toFixed(2)
        : ''
      : typeof rawAmount === 'string'
        ? rawAmount.trim()
        : '';

  if (!rawStr || !DECIMAL_MONEY_REGEX.test(rawStr)) {
    throw new PaymentReceiptValidationError(
      `${fieldName} debe ser un monto decimal positivo con máximo 2 decimales.`,
    );
  }

  const [wholePart, fracPart = ''] = rawStr.split('.');
  const cents = Number(wholePart) * 100 + Number(fracPart.padEnd(2, '0'));

  if (!Number.isSafeInteger(cents) || cents <= 0) {
    throw new PaymentReceiptValidationError(
      `${fieldName} debe ser estrictamente mayor a 0.00.`,
    );
  }

  return cents;
}

export function formatCentsToDecimal(cents: number): string {
  return (cents / 100).toFixed(2);
}

/**
 * Verifica que monto y moneda (`USD`) del comprobante coincidan exactamente
 * por centavos con el pago confirmado en `payments`.
 */
export function assertReceiptMatchesPaymentAmount(
  receiptAmount: string | number,
  receiptCurrency: string,
  paymentAmount: string | number,
  paymentCurrency: string = PAYMENT_RECEIPT_CURRENCY_USD,
): string {
  if (
    typeof receiptCurrency !== 'string' ||
    receiptCurrency.trim() !== PAYMENT_RECEIPT_CURRENCY_USD
  ) {
    throw new PaymentReceiptAmountMismatchError(
      `La moneda del comprobante debe ser estrictamente "${PAYMENT_RECEIPT_CURRENCY_USD}".`,
    );
  }

  if (paymentCurrency.trim() !== PAYMENT_RECEIPT_CURRENCY_USD) {
    throw new PaymentReceiptAmountMismatchError(
      `La moneda del pago (${paymentCurrency}) no coincide con "${PAYMENT_RECEIPT_CURRENCY_USD}".`,
    );
  }

  const receiptCents = parseMoneyToExactCents(receiptAmount, 'receipt.amount');
  const paymentCents = parseMoneyToExactCents(paymentAmount, 'payment.amount');

  if (receiptCents !== paymentCents) {
    throw new PaymentReceiptAmountMismatchError(
      `El monto del comprobante (${formatCentsToDecimal(receiptCents)} USD) difiere del monto del pago (${formatCentsToDecimal(paymentCents)} USD).`,
    );
  }

  return formatCentsToDecimal(receiptCents);
}

export interface ReadyReceiptMetadataInput {
  readonly storageKey?: string | null;
  readonly mimeType?: string | null;
  readonly fileSize?: number | null;
  readonly sha256?: string | null;
  readonly storedAt?: Date | null;
}

export interface ValidatedReadyReceiptMetadata {
  readonly storageKey: string;
  readonly mimeType: string;
  readonly fileSize: number;
  readonly sha256: string;
  readonly storedAt: Date;
}

export function validateReadyReceiptMetadata(
  input: ReadyReceiptMetadataInput,
): ValidatedReadyReceiptMetadata {
  if (
    !input.storageKey ||
    !input.mimeType ||
    input.fileSize === undefined ||
    input.fileSize === null ||
    !input.sha256 ||
    !(input.storedAt instanceof Date) ||
    Number.isNaN(input.storedAt.getTime())
  ) {
    throw new PaymentReceiptReadyInvariantError(
      'No se puede marcar el comprobante como READY sin storageKey, mimeType, fileSize, sha256 y storedAt válidos.',
    );
  }

  return {
    storageKey: validateReceiptStorageKey(input.storageKey),
    mimeType: validateReceiptMimeType(input.mimeType),
    fileSize: validateReceiptFileSize(input.fileSize),
    sha256: validateReceiptSha256(input.sha256),
    storedAt: input.storedAt,
  };
}

export function sanitizeReceiptLastError(
  rawError?: string | null,
): string | null {
  if (rawError === undefined || rawError === null) {
    return null;
  }
  const trimmed = String(rawError).trim();
  if (!trimmed) {
    return null;
  }

  let sanitized = sanitizeWompiLogString(trimmed);
  // Redactar URLs completas con query string (posibles URLs firmadas S3)
  sanitized = sanitized.replace(
    /https?:\/\/[^\s"'<>]+\?[^\s"'<>]+/gi,
    '[REDACTED_SIGNED_URL]',
  );
  sanitized = sanitized.replace(
    /(X-Amz-Signature|X-Amz-Credential|Signature|AWSAccessKeyId)=[^\s&"']+/gi,
    '$1=[REDACTED]',
  );

  return sanitized.slice(0, PAYMENT_RECEIPT_LAST_ERROR_MAX_LENGTH);
}
