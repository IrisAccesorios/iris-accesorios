import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import * as net from 'net';
import { WompiAuthService } from '../auth/wompi-auth.service';
import { WompiAuthError, WompiAuthErrorCode } from '../auth/wompi-auth.errors';
import { WompiConfigService } from '../config/wompi-config.service';
import { WOMPI_OFFICIAL_API_HOSTS } from '../config/wompi-env.validators';
import {
  WompiAplicativoResponse,
  WompiCreateLinkRequest,
  WompiCreateLinkResponse,
  WompiDisableLinkResponse,
  WompiGetLinkResponse,
  WompiTransactionResponse,
} from '../contracts/wompi-external.dtos';
import { serializeWompiCreateLinkRequest } from '../contracts/wompi-request-serializer';
import {
  validateWompiAplicativoResponse,
  validateWompiCreateLinkResponse,
  validateWompiDisableLinkResponse,
  validateWompiGetLinkResponse,
  validateWompiTransactionResponse,
} from '../contracts/wompi-response.validators';
import {
  classifyWompiHttpStatus,
  WompiApiError,
  WompiApiErrorCode,
} from './wompi-api.errors';
import { sanitizeWompiLogString } from './wompi-log-sanitizer.util';

export const WOMPI_HTTP_TRANSPORT = 'WOMPI_HTTP_TRANSPORT';
export const WOMPI_HTTP_SLEEPER = 'WOMPI_HTTP_SLEEPER';
export const WOMPI_HTTP_CLOCK = 'WOMPI_HTTP_CLOCK';
export const WOMPI_HTTP_CLIENT_OPTIONS = 'WOMPI_HTTP_CLIENT_OPTIONS';

export type WompiHttpMethod = 'GET' | 'POST' | 'PUT';

export interface WompiHttpTransportRequest {
  readonly url: string;
  readonly method: WompiHttpMethod;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal: AbortSignal;
  readonly redirect: 'manual';
}

export interface WompiHttpTransportHeaders {
  get(name: string): string | null;
}

export interface WompiHttpTransportResponse {
  readonly status: number;
  readonly headers?: WompiHttpTransportHeaders;
  text?(): Promise<string>;
  arrayBuffer?(): Promise<ArrayBuffer>;
}

export interface WompiHttpTransport {
  execute(
    request: WompiHttpTransportRequest,
  ): Promise<WompiHttpTransportResponse>;
}

export interface WompiHttpSleeper {
  sleep(ms: number): Promise<void>;
}

export interface WompiHttpClock {
  now(): number;
}

export interface WompiHttpClientOptions {
  readonly maxGetAttempts?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly maxRetryAfterMs?: number;
  readonly maxResponseBytes?: number;
  readonly jitterFn?: () => number;
}

export interface WompiBinaryResponse {
  readonly content: Buffer;
  readonly contentType: string;
  readonly byteLength: number;
}

const DEFAULT_MAX_GET_ATTEMPTS = 3;
const DEFAULT_BASE_BACKOFF_MS = 200;
const DEFAULT_MAX_BACKOFF_MS = 5000;
const DEFAULT_MAX_RETRY_AFTER_MS = 15000;
const DEFAULT_MAX_RESPONSE_BYTES = 1024 * 1024; // 1 MB

class NativeFetchWompiHttpTransport implements WompiHttpTransport {
  public async execute(
    request: WompiHttpTransportRequest,
  ): Promise<WompiHttpTransportResponse> {
    return fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: request.signal,
      redirect: request.redirect,
    });
  }
}

const DEFAULT_SLEEPER: WompiHttpSleeper = {
  sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const DEFAULT_CLOCK: WompiHttpClock = {
  now: () => Date.now(),
};

/**
 * Cliente HTTP resiliente y blindado para la API v1 de Wompi El Salvador.
 *
 * Controles implementados:
 * - Resolución exclusiva de rutas relativas contra `WompiConfigService.getEndpoints().apiUrl`.
 * - Validación previa de protocolo HTTPS y allowlist oficial antes de adjuntar `Bearer`.
 * - Deshabilitación de redirecciones automáticas (`redirect: 'manual'`).
 * - Backoff exponencial con jitter + respeto de `Retry-After` en lecturas `GET`.
 * - Exclusión estricta de reintentos automáticos en `POST` ante timeouts/5xx/red (`ambiguous: true`).
 * - Límite de tamaño de respuesta en bytes previo a `JSON.parse` y validación runtime.
 * - Sanitización estricta de tokens y PII en todos los logs.
 */
@Injectable()
export class WompiHttpClient {
  private readonly logger = new Logger(WompiHttpClient.name);
  private readonly transport: WompiHttpTransport;
  private readonly sleeper: WompiHttpSleeper;
  private readonly clock: WompiHttpClock;

  private readonly maxGetAttempts: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly maxRetryAfterMs: number;
  private readonly maxResponseBytes: number;
  private readonly jitterFn: () => number;

  constructor(
    private readonly wompiConfig: WompiConfigService,
    private readonly wompiAuth: WompiAuthService,
    @Optional()
    @Inject(WOMPI_HTTP_TRANSPORT)
    transport?: WompiHttpTransport,
    @Optional()
    @Inject(WOMPI_HTTP_SLEEPER)
    sleeper?: WompiHttpSleeper,
    @Optional()
    @Inject(WOMPI_HTTP_CLOCK)
    clock?: WompiHttpClock,
    @Optional()
    @Inject(WOMPI_HTTP_CLIENT_OPTIONS)
    options?: WompiHttpClientOptions,
  ) {
    this.transport = transport ?? new NativeFetchWompiHttpTransport();
    this.sleeper = sleeper ?? DEFAULT_SLEEPER;
    this.clock = clock ?? DEFAULT_CLOCK;

    this.maxGetAttempts = Math.max(
      1,
      options?.maxGetAttempts ?? DEFAULT_MAX_GET_ATTEMPTS,
    );
    this.baseBackoffMs = Math.max(
      1,
      options?.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS,
    );
    this.maxBackoffMs = Math.max(
      this.baseBackoffMs,
      options?.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS,
    );
    this.maxRetryAfterMs = Math.max(
      100,
      options?.maxRetryAfterMs ?? DEFAULT_MAX_RETRY_AFTER_MS,
    );
    this.maxResponseBytes = Math.max(
      1024,
      options?.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
    );
    this.jitterFn = options?.jitterFn ?? Math.random;
  }

  public async getAplicativo(): Promise<WompiAplicativoResponse> {
    const raw = await this.requestJson('GET', '/Aplicativo');
    return validateWompiAplicativoResponse(raw);
  }

  public async createEnlacePago(
    request: WompiCreateLinkRequest,
  ): Promise<WompiCreateLinkResponse> {
    const cleanPayload = serializeWompiCreateLinkRequest(request);
    const raw = await this.requestJson('POST', '/EnlacePago', cleanPayload);
    return validateWompiCreateLinkResponse(raw);
  }

  public async getEnlacePago(
    idEnlace: string | number,
  ): Promise<WompiGetLinkResponse> {
    const safeId = encodeURIComponent(String(idEnlace).trim());
    const raw = await this.requestJson('GET', `/EnlacePago/${safeId}`);
    return validateWompiGetLinkResponse(raw);
  }

  public async disableEnlacePago(
    idEnlace: string | number,
  ): Promise<WompiDisableLinkResponse> {
    const safeId = encodeURIComponent(String(idEnlace).trim());
    const raw = await this.requestJson(
      'PUT',
      `/EnlacePago/${safeId}/desactivar`,
    );
    return validateWompiDisableLinkResponse(raw, idEnlace);
  }

  public async getTransaccionCompra(
    idTransaccion: string,
  ): Promise<WompiTransactionResponse> {
    const safeId = encodeURIComponent(String(idTransaccion).trim());
    const raw = await this.requestJson('GET', `/TransaccionCompra/${safeId}`);
    return validateWompiTransactionResponse(raw);
  }

  public async getComprobanteTransaccion(
    idTransaccion: string,
  ): Promise<WompiBinaryResponse> {
    const safeId = encodeURIComponent(String(idTransaccion).trim());
    const result = await this.executeRequest(
      'GET',
      `/TransaccionCompra/${safeId}/comprobante`,
    );
    return {
      content: result.buffer,
      contentType: result.contentType || 'application/pdf',
      byteLength: result.buffer.byteLength,
    };
  }

  /**
   * Ejecuta una petición JSON contra Wompi con validación de host, timeout,
   * política de reintentos según método HTTP y límite de tamaño de cuerpo.
   */
  public async requestJson<T = unknown>(
    method: WompiHttpMethod,
    relativePath: string,
    body?: unknown,
  ): Promise<T> {
    const result = await this.executeRequest(method, relativePath, body);
    if (result.buffer.byteLength === 0) {
      if (method === 'PUT') {
        return null as T;
      }
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
        'Wompi devolvió un cuerpo vacío cuando se esperaba JSON.',
        {
          httpStatus: result.status,
          retryable: false,
          ambiguous: method === 'POST',
        },
      );
    }

    const rawText = result.buffer.toString('utf-8');
    try {
      return JSON.parse(rawText) as T;
    } catch {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
        'La respuesta de la API de Wompi no es un JSON válido.',
        {
          httpStatus: result.status,
          retryable: false,
          ambiguous: method === 'POST',
        },
      );
    }
  }

  private async executeRequest(
    method: WompiHttpMethod,
    relativePath: string,
    body?: unknown,
  ): Promise<{ buffer: Buffer; status: number; contentType: string | null }> {
    if (!this.wompiConfig.isEnabled()) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_DISABLED,
        'La integración con Wompi está deshabilitada (WOMPI_ENABLED=false).',
        { retryable: false, ambiguous: false },
      );
    }

    // 1. Blindaje de destino ANTES de solicitar o adjuntar el Bearer Token
    const targetUrl = this.resolveAndValidateTargetUrl(relativePath);
    const isMutation = method === 'POST' || method === 'PUT';
    const maxAttempts = method === 'GET' ? this.maxGetAttempts : 1;

    let attempt = 0;
    let authRetryUsed = false;
    let currentToken = await this.obtainToken();

    while (true) {
      attempt += 1;
      try {
        return await this.sendSingleAttempt(
          method,
          targetUrl,
          relativePath,
          currentToken,
          body,
        );
      } catch (err) {
        const apiError = this.normalizeCaughtError(
          err,
          isMutation,
          currentToken,
        );

        // Manejo controlado de HTTP 401: máximo 1 renovación por operación
        if (
          apiError.code === WompiApiErrorCode.WOMPI_UNAUTHORIZED &&
          !authRetryUsed
        ) {
          authRetryUsed = true;
          this.logger.warn(
            sanitizeWompiLogString(
              `Wompi respondió 401 en ${method} ${relativePath}; renovando token una única vez.`,
              [currentToken],
            ),
          );
          currentToken = await this.refreshTokenAfter401(currentToken);
          // No consume el presupuesto de reintentos transitorios en GET; en POST/PUT ejecuta 1 reintento único de auth
          attempt = Math.max(0, attempt - 1);
          continue;
        }

        // Política estricta: solo GET reintenta ante errores transitorios acotados
        const canRetryTransient =
          method === 'GET' && apiError.retryable && attempt < maxAttempts;

        if (!canRetryTransient) {
          this.logger.error(
            sanitizeWompiLogString(
              `Fallo en Wompi ${method} ${relativePath} [code=${apiError.code}, status=${apiError.httpStatus ?? 'N/A'}, ambiguous=${apiError.ambiguous}, attempt=${attempt}]`,
              [currentToken],
            ),
          );
          throw apiError;
        }

        const delayMs = this.computeRetryDelayMs(
          attempt,
          apiError.retryAfterMs,
        );
        this.logger.warn(
          sanitizeWompiLogString(
            `Reintentando lectura Wompi ${method} ${relativePath} en ${delayMs}ms (intento ${attempt + 1}/${maxAttempts}, motivo=${apiError.code})`,
            [currentToken],
          ),
        );
        await this.sleeper.sleep(delayMs);
      }
    }
  }

  private resolveAndValidateTargetUrl(relativePath: string): string {
    const trimmedPath = String(relativePath || '').trim();
    if (
      !trimmedPath ||
      !trimmedPath.startsWith('/') ||
      trimmedPath.startsWith('//') ||
      /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmedPath) ||
      trimmedPath.includes('@') ||
      trimmedPath.includes('\\')
    ) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_HOST_NOT_ALLOWED,
        'Ruta destino inválida: solo se permiten rutas relativas hacia el host oficial de Wompi.',
        { retryable: false, ambiguous: false },
      );
    }

    const baseApiUrl = this.wompiConfig.getEndpoints().apiUrl;
    let baseParsed: URL;
    let targetParsed: URL;
    try {
      baseParsed = new URL(baseApiUrl);
      targetParsed = new URL(trimmedPath, baseParsed);
    } catch {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_HOST_NOT_ALLOWED,
        'No se pudo resolver una URL válida contra el endpoint oficial de Wompi.',
        { retryable: false, ambiguous: false },
      );
    }

    const hostname = targetParsed.hostname.toLowerCase();
    if (
      targetParsed.protocol !== 'https:' ||
      targetParsed.origin !== baseParsed.origin ||
      targetParsed.username ||
      targetParsed.password ||
      net.isIP(hostname) !== 0 ||
      !WOMPI_OFFICIAL_API_HOSTS.includes(hostname)
    ) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_HOST_NOT_ALLOWED,
        `Destino bloqueado por allowlist de Wompi (${hostname || 'desconocido'}).`,
        { retryable: false, ambiguous: false },
      );
    }

    return targetParsed.toString();
  }

  private async obtainToken(): Promise<string> {
    try {
      return await this.wompiAuth.getAccessToken();
    } catch (err) {
      throw this.mapAuthErrorToApiError(err);
    }
  }

  private async refreshTokenAfter401(failedToken: string): Promise<string> {
    try {
      return await this.wompiAuth.refreshAfterUnauthorized(failedToken);
    } catch (err) {
      throw this.mapAuthErrorToApiError(err);
    }
  }

  private mapAuthErrorToApiError(err: unknown): WompiApiError {
    if (err instanceof WompiApiError) {
      return err;
    }
    if (err instanceof WompiAuthError) {
      if (err.code === WompiAuthErrorCode.WOMPI_DISABLED) {
        return new WompiApiError(
          WompiApiErrorCode.WOMPI_DISABLED,
          err.message,
          { retryable: false, ambiguous: false },
        );
      }
      if (err.code === WompiAuthErrorCode.WOMPI_AUTH_TIMEOUT) {
        return new WompiApiError(WompiApiErrorCode.WOMPI_TIMEOUT, err.message, {
          retryable: false,
          ambiguous: false,
        });
      }
      if (
        err.code === WompiAuthErrorCode.WOMPI_AUTH_INVALID_CREDENTIALS ||
        err.code === WompiAuthErrorCode.WOMPI_AUTH_UNAUTHORIZED_RETRY_EXHAUSTED
      ) {
        return new WompiApiError(
          WompiApiErrorCode.WOMPI_UNAUTHORIZED,
          err.message,
          {
            httpStatus: err.httpStatus ?? 401,
            retryable: false,
            ambiguous: false,
          },
        );
      }
      return new WompiApiError(
        WompiApiErrorCode.WOMPI_TRANSPORT_ERROR,
        err.message,
        {
          httpStatus: err.httpStatus,
          retryable: err.retryable,
          ambiguous: false,
        },
      );
    }
    return new WompiApiError(
      WompiApiErrorCode.WOMPI_UNAUTHORIZED,
      'Fallo inesperado al obtener el token de autorización de Wompi.',
      { retryable: false, ambiguous: false },
    );
  }

  private async sendSingleAttempt(
    method: WompiHttpMethod,
    targetUrl: string,
    relativePath: string,
    token: string,
    body?: unknown,
  ): Promise<{ buffer: Buffer; status: number; contentType: string | null }> {
    const isMutation = method === 'POST' || method === 'PUT';
    const { httpTimeoutMs } = this.wompiConfig.getTimings();

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    };

    let serializedBody: string | undefined;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      serializedBody = JSON.stringify(body);
    }

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), httpTimeoutMs);

    let response: WompiHttpTransportResponse;
    try {
      response = await this.transport.execute({
        url: targetUrl,
        method,
        headers,
        body: serializedBody,
        signal: controller.signal,
        redirect: 'manual',
      });
    } catch (err: any) {
      if (
        err?.name === 'AbortError' ||
        err?.name === 'TimeoutError' ||
        controller.signal.aborted
      ) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_TIMEOUT,
          isMutation
            ? `Timeout (${httpTimeoutMs}ms) en ${method} ${relativePath}; el estado remoto en Wompi es ambiguo.`
            : `Timeout (${httpTimeoutMs}ms) al consultar ${method} ${relativePath} en Wompi.`,
          {
            retryable: !isMutation,
            ambiguous: isMutation,
          },
        );
      }

      const safeMessage = sanitizeWompiLogString(
        err?.message || 'Error de transporte HTTP',
        [token],
      );
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_TRANSPORT_ERROR,
        `Error de transporte al conectar con Wompi: ${safeMessage}`,
        {
          retryable: !isMutation,
          ambiguous: isMutation,
        },
      );
    } finally {
      clearTimeout(timeoutHandle);
    }

    // Bloqueo de redirecciones externas para proteger el token Bearer
    if (response.status >= 300 && response.status < 400) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_HOST_NOT_ALLOWED,
        `Wompi intentó redirigir (HTTP ${response.status}); redirección bloqueada por seguridad.`,
        {
          httpStatus: response.status,
          retryable: false,
          ambiguous: false,
        },
      );
    }

    // Validar tamaño declarado antes de leer cuerpo
    const contentLengthHeader = response.headers?.get('content-length');
    if (contentLengthHeader) {
      const declaredBytes = Number(contentLengthHeader);
      if (
        Number.isFinite(declaredBytes) &&
        declaredBytes > this.maxResponseBytes
      ) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_RESPONSE_TOO_LARGE,
          `La respuesta de Wompi excede el límite máximo permitido (${this.maxResponseBytes} bytes).`,
          {
            httpStatus: response.status,
            retryable: false,
            ambiguous: false,
          },
        );
      }
    }

    const buffer = await this.readResponseWithLimit(response);

    if (response.status < 200 || response.status >= 300) {
      const retryAfterMs = this.parseRetryAfterMs(
        response.headers?.get('retry-after') ?? null,
      );
      throw classifyWompiHttpStatus(response.status, {
        isMutation,
        retryAfterMs,
      });
    }

    const contentType = response.headers?.get('content-type') ?? null;
    return { buffer, status: response.status, contentType };
  }

  private async readResponseWithLimit(
    response: WompiHttpTransportResponse,
  ): Promise<Buffer> {
    let buffer: Buffer;
    if (typeof response.arrayBuffer === 'function') {
      const arr = await response.arrayBuffer();
      buffer = Buffer.from(arr);
    } else if (typeof response.text === 'function') {
      const text = await response.text();
      buffer = Buffer.from(text, 'utf-8');
    } else {
      buffer = Buffer.alloc(0);
    }

    if (buffer.byteLength > this.maxResponseBytes) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_RESPONSE_TOO_LARGE,
        `La respuesta de Wompi (${buffer.byteLength} bytes) excede el límite máximo de ${this.maxResponseBytes} bytes.`,
        {
          httpStatus: response.status,
          retryable: false,
          ambiguous: false,
        },
      );
    }

    return buffer;
  }

  private parseRetryAfterMs(headerValue: string | null): number | undefined {
    if (!headerValue || !headerValue.trim()) {
      return undefined;
    }
    const trimmed = headerValue.trim();
    if (/^\d+$/.test(trimmed)) {
      const seconds = Number(trimmed);
      if (Number.isFinite(seconds) && seconds >= 0) {
        return Math.min(seconds * 1000, this.maxRetryAfterMs);
      }
    }
    const parsedDateMs = Date.parse(trimmed);
    if (!Number.isNaN(parsedDateMs)) {
      const delta = Math.max(0, parsedDateMs - this.clock.now());
      return Math.min(delta, this.maxRetryAfterMs);
    }
    return undefined;
  }

  private computeRetryDelayMs(attempt: number, retryAfterMs?: number): number {
    if (retryAfterMs !== undefined && Number.isFinite(retryAfterMs)) {
      return Math.max(0, Math.min(retryAfterMs, this.maxRetryAfterMs));
    }
    const exp = Math.min(
      this.maxBackoffMs,
      this.baseBackoffMs * Math.pow(2, Math.max(0, attempt - 1)),
    );
    const rawJitter = this.jitterFn();
    const clampedJitter = Number.isFinite(rawJitter)
      ? Math.min(1, Math.max(0, rawJitter))
      : 0.5;
    return Math.round(exp * (0.5 + 0.5 * clampedJitter));
  }

  private normalizeCaughtError(
    err: unknown,
    isMutation: boolean,
    tokenToScrub: string,
  ): WompiApiError {
    if (err instanceof WompiApiError) {
      return err;
    }
    const rawMessage =
      err instanceof Error
        ? err.message
        : 'Error inesperado en cliente HTTP Wompi';
    return new WompiApiError(
      WompiApiErrorCode.WOMPI_TRANSPORT_ERROR,
      sanitizeWompiLogString(rawMessage, [tokenToScrub]),
      {
        retryable: !isMutation,
        ambiguous: isMutation,
      },
    );
  }
}
