import { HttpStatus } from '@nestjs/common';
import { OrderErrorCode } from '../../../orders/enums/order-error-code.enum';
import { WompiAuthError } from '../auth/wompi-auth.errors';
import { WompiCapabilitiesError } from '../capabilities/wompi-capabilities.errors';
import { WompiApiError } from '../http/wompi-api.errors';
import {
  sanitizeWompiLogPayload,
  sanitizeWompiLogString,
} from '../http/wompi-log-sanitizer.util';

export enum WompiDomainErrorCode {
  PAYMENT_METHOD_NOT_ALLOWED = OrderErrorCode.PAYMENT_METHOD_NOT_ALLOWED,
  PAYMENT_METHOD_DISABLED = OrderErrorCode.PAYMENT_METHOD_DISABLED,
  PAYMENT_PROVIDER_UNAVAILABLE = OrderErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
  PAYMENT_APPROVAL_EVIDENCE_REQUIRED = OrderErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
  ORDER_CANCELLATION_BLOCKED_BY_PAYMENT = OrderErrorCode.ORDER_CANCELLATION_BLOCKED_BY_PAYMENT,
  INVALID_PAYMENT_STATE_TRANSITION = OrderErrorCode.INVALID_PAYMENT_STATE_TRANSITION,
  PAYMENT_LINK_EXPIRED = OrderErrorCode.PAYMENT_LINK_EXPIRED,
  PAYMENT_RETRY_NOT_ALLOWED = OrderErrorCode.PAYMENT_RETRY_NOT_ALLOWED,
  PAYMENT_INCIDENT_CONFLICT = OrderErrorCode.PAYMENT_INCIDENT_CONFLICT,
  PAYMENT_INVARIANT_VIOLATION = OrderErrorCode.PAYMENT_INVARIANT_VIOLATION,
  RESERVATION_ALREADY_CONSUMED = OrderErrorCode.RESERVATION_ALREADY_CONSUMED,
}

export const WOMPI_DOMAIN_ERROR_HTTP_STATUS: Readonly<
  Record<WompiDomainErrorCode, HttpStatus>
> = Object.freeze({
  [WompiDomainErrorCode.PAYMENT_METHOD_NOT_ALLOWED]:
    HttpStatus.UNPROCESSABLE_ENTITY,
  [WompiDomainErrorCode.PAYMENT_METHOD_DISABLED]:
    HttpStatus.UNPROCESSABLE_ENTITY,
  [WompiDomainErrorCode.PAYMENT_PROVIDER_UNAVAILABLE]:
    HttpStatus.SERVICE_UNAVAILABLE,
  [WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED]:
    HttpStatus.FORBIDDEN,
  [WompiDomainErrorCode.ORDER_CANCELLATION_BLOCKED_BY_PAYMENT]:
    HttpStatus.CONFLICT,
  [WompiDomainErrorCode.INVALID_PAYMENT_STATE_TRANSITION]: HttpStatus.CONFLICT,
  [WompiDomainErrorCode.PAYMENT_LINK_EXPIRED]: HttpStatus.CONFLICT,
  [WompiDomainErrorCode.PAYMENT_RETRY_NOT_ALLOWED]: HttpStatus.CONFLICT,
  [WompiDomainErrorCode.PAYMENT_INCIDENT_CONFLICT]: HttpStatus.CONFLICT,
  [WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION]: HttpStatus.CONFLICT,
  [WompiDomainErrorCode.RESERVATION_ALREADY_CONSUMED]: HttpStatus.CONFLICT,
});

const PUBLIC_DEFAULT_MESSAGES: Readonly<Record<WompiDomainErrorCode, string>> =
  Object.freeze({
    [WompiDomainErrorCode.PAYMENT_METHOD_NOT_ALLOWED]:
      'El método de pago seleccionado no está permitido para esta compra.',
    [WompiDomainErrorCode.PAYMENT_METHOD_DISABLED]:
      'El método de pago seleccionado se encuentra deshabilitado.',
    [WompiDomainErrorCode.PAYMENT_PROVIDER_UNAVAILABLE]:
      'La pasarela de pagos en línea no está disponible en este momento.',
    [WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED]:
      'No se puede confirmar el pago sin evidencia bancaria verificada.',
    [WompiDomainErrorCode.ORDER_CANCELLATION_BLOCKED_BY_PAYMENT]:
      'La orden no puede cancelarse mientras exista un pago aprobado o en verificación.',
    [WompiDomainErrorCode.INVALID_PAYMENT_STATE_TRANSITION]:
      'La transición de estado de pago solicitada no es válida.',
    [WompiDomainErrorCode.PAYMENT_LINK_EXPIRED]:
      'El enlace de pago ha expirado.',
    [WompiDomainErrorCode.PAYMENT_RETRY_NOT_ALLOWED]:
      'No es posible generar un nuevo intento de pago para esta orden.',
    [WompiDomainErrorCode.PAYMENT_INCIDENT_CONFLICT]:
      'Se detectó un conflicto de transacción que requiere revisión operativa.',
    [WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION]:
      'Operación rechazada por inconsistencia en las reglas de pago.',
    [WompiDomainErrorCode.RESERVATION_ALREADY_CONSUMED]:
      'La reserva de inventario de esta orden ya fue consumida.',
  });

export class WompiDomainException extends Error {
  public readonly httpStatus: HttpStatus;
  public readonly safeDetails?: Record<string, unknown>;

  constructor(
    public readonly code: WompiDomainErrorCode,
    message?: string,
    safeDetails?: Record<string, unknown>,
  ) {
    super(
      message ? sanitizeWompiLogString(message) : PUBLIC_DEFAULT_MESSAGES[code],
    );
    this.name = 'WompiDomainException';
    this.httpStatus =
      WOMPI_DOMAIN_ERROR_HTTP_STATUS[code] ?? HttpStatus.CONFLICT;
    if (safeDetails) {
      this.safeDetails = sanitizeWompiLogPayload(safeDetails) as Record<
        string,
        unknown
      >;
    }
  }
}

export interface PublicSerializedWompiError {
  readonly success: false;
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: Record<string, unknown>;
  };
  readonly timestamp: string;
}

/**
 * Serializa cualquier error hacia respuestas HTTP públicas garantizando ausencia
 * total de stack traces, respuestas crudas de Wompi, headers HTTP, `client_secret` o tokens.
 */
export function serializeWompiPublicError(
  error: unknown,
  now: Date = new Date(),
): {
  readonly httpStatus: number;
  readonly body: PublicSerializedWompiError;
} {
  const timestamp = now.toISOString();

  if (error instanceof WompiDomainException) {
    return {
      httpStatus: error.httpStatus,
      body: {
        success: false,
        error: {
          code: error.code,
          message: sanitizeWompiLogString(error.message),
          ...(error.safeDetails ? { details: error.safeDetails } : {}),
        },
        timestamp,
      },
    };
  }

  if (
    error instanceof WompiAuthError ||
    error instanceof WompiApiError ||
    error instanceof WompiCapabilitiesError
  ) {
    return {
      httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
      body: {
        success: false,
        error: {
          code: WompiDomainErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
          message:
            PUBLIC_DEFAULT_MESSAGES[
              WompiDomainErrorCode.PAYMENT_PROVIDER_UNAVAILABLE
            ],
        },
        timestamp,
      },
    };
  }

  return {
    httpStatus: HttpStatus.INTERNAL_SERVER_ERROR,
    body: {
      success: false,
      error: {
        code: OrderErrorCode.CONFLICT,
        message:
          'No fue posible completar la operación de pago en este momento.',
      },
      timestamp,
    },
  };
}
