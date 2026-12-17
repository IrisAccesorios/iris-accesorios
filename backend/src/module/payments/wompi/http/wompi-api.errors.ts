export enum WompiApiErrorCode {
  WOMPI_BAD_REQUEST = 'WOMPI_BAD_REQUEST',
  WOMPI_UNAUTHORIZED = 'WOMPI_UNAUTHORIZED',
  WOMPI_FORBIDDEN = 'WOMPI_FORBIDDEN',
  WOMPI_NOT_FOUND = 'WOMPI_NOT_FOUND',
  WOMPI_RATE_LIMITED = 'WOMPI_RATE_LIMITED',
  WOMPI_SERVER_ERROR = 'WOMPI_SERVER_ERROR',
  WOMPI_TIMEOUT = 'WOMPI_TIMEOUT',
  WOMPI_TRANSPORT_ERROR = 'WOMPI_TRANSPORT_ERROR',
  WOMPI_INVALID_RESPONSE = 'WOMPI_INVALID_RESPONSE',
  WOMPI_RESPONSE_TOO_LARGE = 'WOMPI_RESPONSE_TOO_LARGE',
  WOMPI_HOST_NOT_ALLOWED = 'WOMPI_HOST_NOT_ALLOWED',
  WOMPI_DISABLED = 'WOMPI_DISABLED',
}

export type WompiApiErrorCategory =
  | 'CLIENT_ERROR'
  | 'AUTH_ERROR'
  | 'RATE_LIMIT'
  | 'SERVER_ERROR'
  | 'TIMEOUT'
  | 'TRANSPORT'
  | 'CONTRACT'
  | 'SECURITY'
  | 'CONFIGURATION';

export interface WompiApiErrorOptions {
  httpStatus?: number;
  retryable: boolean;
  ambiguous: boolean;
  retryAfterMs?: number;
  category?: WompiApiErrorCategory;
}

const DEFAULT_CATEGORY_BY_CODE: Record<
  WompiApiErrorCode,
  WompiApiErrorCategory
> = {
  [WompiApiErrorCode.WOMPI_BAD_REQUEST]: 'CLIENT_ERROR',
  [WompiApiErrorCode.WOMPI_UNAUTHORIZED]: 'AUTH_ERROR',
  [WompiApiErrorCode.WOMPI_FORBIDDEN]: 'AUTH_ERROR',
  [WompiApiErrorCode.WOMPI_NOT_FOUND]: 'CLIENT_ERROR',
  [WompiApiErrorCode.WOMPI_RATE_LIMITED]: 'RATE_LIMIT',
  [WompiApiErrorCode.WOMPI_SERVER_ERROR]: 'SERVER_ERROR',
  [WompiApiErrorCode.WOMPI_TIMEOUT]: 'TIMEOUT',
  [WompiApiErrorCode.WOMPI_TRANSPORT_ERROR]: 'TRANSPORT',
  [WompiApiErrorCode.WOMPI_INVALID_RESPONSE]: 'CONTRACT',
  [WompiApiErrorCode.WOMPI_RESPONSE_TOO_LARGE]: 'CONTRACT',
  [WompiApiErrorCode.WOMPI_HOST_NOT_ALLOWED]: 'SECURITY',
  [WompiApiErrorCode.WOMPI_DISABLED]: 'CONFIGURATION',
};

/**
 * Error normalizado del cliente HTTP hacia la API de Wompi El Salvador.
 * Expone códigos internos estables, semántica de reintentos y bandera `ambiguous`
 * para evitar reintentos duplicados en mutaciones `POST` tras timeouts o fallos 5xx.
 */
export class WompiApiError extends Error {
  public readonly code: WompiApiErrorCode;
  public readonly category: WompiApiErrorCategory;
  public readonly httpStatus?: number;
  public readonly retryable: boolean;
  public readonly ambiguous: boolean;
  public readonly retryAfterMs?: number;

  constructor(
    code: WompiApiErrorCode,
    message: string,
    options: WompiApiErrorOptions,
  ) {
    super(message);
    this.name = 'WompiApiError';
    this.code = code;
    this.category = options.category ?? DEFAULT_CATEGORY_BY_CODE[code];
    this.httpStatus = options.httpStatus;
    this.retryable = options.retryable;
    this.ambiguous = options.ambiguous;
    this.retryAfterMs = options.retryAfterMs;
    Object.setPrototypeOf(this, WompiApiError.prototype);
  }

  public toJSON() {
    return {
      name: this.name,
      code: this.code,
      category: this.category,
      message: this.message,
      httpStatus: this.httpStatus ?? null,
      retryable: this.retryable,
      ambiguous: this.ambiguous,
      retryAfterMs: this.retryAfterMs ?? null,
    };
  }
}

export function classifyWompiHttpStatus(
  status: number,
  options: { isMutation: boolean; retryAfterMs?: number },
): WompiApiError {
  const { isMutation, retryAfterMs } = options;

  if (status === 400 || status === 422) {
    return new WompiApiError(
      WompiApiErrorCode.WOMPI_BAD_REQUEST,
      `La solicitud fue rechazada por validación de Wompi (HTTP ${status}).`,
      { httpStatus: status, retryable: false, ambiguous: false },
    );
  }

  if (status === 401) {
    return new WompiApiError(
      WompiApiErrorCode.WOMPI_UNAUTHORIZED,
      'Wompi rechazó la autenticación Bearer (HTTP 401).',
      { httpStatus: status, retryable: false, ambiguous: false },
    );
  }

  if (status === 403) {
    return new WompiApiError(
      WompiApiErrorCode.WOMPI_FORBIDDEN,
      'Acceso denegado por Wompi para el recurso solicitado (HTTP 403).',
      { httpStatus: status, retryable: false, ambiguous: false },
    );
  }

  if (status === 404) {
    return new WompiApiError(
      WompiApiErrorCode.WOMPI_NOT_FOUND,
      'El recurso solicitado no existe en Wompi (HTTP 404).',
      { httpStatus: status, retryable: false, ambiguous: false },
    );
  }

  if (status === 429) {
    return new WompiApiError(
      WompiApiErrorCode.WOMPI_RATE_LIMITED,
      'Wompi limitó temporalmente la tasa de peticiones (HTTP 429).',
      {
        httpStatus: status,
        retryable: !isMutation,
        ambiguous: false,
        retryAfterMs,
      },
    );
  }

  if (status >= 500) {
    return new WompiApiError(
      WompiApiErrorCode.WOMPI_SERVER_ERROR,
      isMutation
        ? `Error de servidor en Wompi (HTTP ${status}) durante operación mutante; resultado ambiguo.`
        : `Error transitorio de servidor en Wompi (HTTP ${status}).`,
      {
        httpStatus: status,
        retryable: !isMutation,
        ambiguous: isMutation,
      },
    );
  }

  return new WompiApiError(
    WompiApiErrorCode.WOMPI_BAD_REQUEST,
    `Respuesta HTTP no exitosa de Wompi (HTTP ${status}).`,
    { httpStatus: status, retryable: false, ambiguous: false },
  );
}
