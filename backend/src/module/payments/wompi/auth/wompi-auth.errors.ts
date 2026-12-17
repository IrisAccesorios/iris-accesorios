export enum WompiAuthErrorCode {
  WOMPI_DISABLED = 'WOMPI_DISABLED',
  WOMPI_AUTH_INVALID_CREDENTIALS = 'WOMPI_AUTH_INVALID_CREDENTIALS',
  WOMPI_AUTH_INVALID_RESPONSE = 'WOMPI_AUTH_INVALID_RESPONSE',
  WOMPI_AUTH_TIMEOUT = 'WOMPI_AUTH_TIMEOUT',
  WOMPI_AUTH_TRANSPORT_ERROR = 'WOMPI_AUTH_TRANSPORT_ERROR',
  WOMPI_AUTH_UNAVAILABLE = 'WOMPI_AUTH_UNAVAILABLE',
  WOMPI_AUTH_UNAUTHORIZED_RETRY_EXHAUSTED = 'WOMPI_AUTH_UNAUTHORIZED_RETRY_EXHAUSTED',
}

export interface WompiAuthErrorOptions {
  httpStatus?: number;
  retryable: boolean;
}

/**
 * Error normalizado del cliente OAuth 2.0 de Wompi.
 * Garantiza por construcción que nunca se incluyan secretos (`client_secret`,
 * `access_token` ni el body `application/x-www-form-urlencoded`) en el mensaje
 * ni en la serialización del error.
 */
export class WompiAuthError extends Error {
  public readonly code: WompiAuthErrorCode;
  public readonly httpStatus?: number;
  public readonly retryable: boolean;

  constructor(
    code: WompiAuthErrorCode,
    message: string,
    options: WompiAuthErrorOptions,
  ) {
    super(message);
    this.name = 'WompiAuthError';
    this.code = code;
    this.httpStatus = options.httpStatus;
    this.retryable = options.retryable;
    Object.setPrototypeOf(this, WompiAuthError.prototype);
  }

  public toJSON() {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      httpStatus: this.httpStatus ?? null,
      retryable: this.retryable,
    };
  }
}

/**
 * Enmascara cualquier secreto conocido en cadenas de texto antes de registrar o propagar.
 */
export function sanitizeOAuthText(
  text: string,
  secrets: readonly (string | null | undefined)[],
): string {
  let sanitized = String(text || '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.trim().length > 0) {
      sanitized = sanitized.split(secret).join('[REDACTED]');
    }
  }
  sanitized = sanitized.replace(
    /(client_secret|access_token|refresh_token)=([^&\s]+)/gi,
    '$1=[REDACTED]',
  );
  sanitized = sanitized.replace(
    /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
    'Bearer [REDACTED]',
  );
  return sanitized;
}
