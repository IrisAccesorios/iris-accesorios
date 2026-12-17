import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import * as crypto from 'crypto';
import { WompiConfigService } from '../config/wompi-config.service';
import {
  WompiAuthError,
  WompiAuthErrorCode,
  sanitizeOAuthText,
} from './wompi-auth.errors';
import {
  WOMPI_AUTH_CLOCK,
  WOMPI_AUTH_HTTP_CLIENT,
  WOMPI_AUTH_OPTIONS,
  WOMPI_OAUTH_CONSTANTS,
} from './wompi-auth.types';
import type {
  WompiAuthClock,
  WompiAuthHttpClient,
  WompiAuthHttpRequest,
  WompiAuthHttpResponse,
  WompiAuthServiceOptions,
  WompiCachedToken,
  WompiOAuthTokenResponse,
} from './wompi-auth.types';

class NativeFetchWompiAuthHttpClient implements WompiAuthHttpClient {
  public async postForm(
    request: WompiAuthHttpRequest,
  ): Promise<WompiAuthHttpResponse> {
    return fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: request.signal,
    });
  }
}

const DEFAULT_CLOCK: WompiAuthClock = {
  now: () => Date.now(),
};

/**
 * Servicio de autenticación OAuth 2.0 (`client_credentials`) para Wompi El Salvador.
 *
 * Características principales:
 * - Solicitud estricta `POST` con `application/x-www-form-urlencoded` (sin secretos en URL).
 * - Caché en memoria con margen de renovación anticipada (safety skew).
 * - Concurrencia single-flight compartiendo una única promesa en vuelo.
 * - Invalidación controlada ante `401` con un máximo de 1 reintento por operación.
 * - Detección de rotación de credenciales mediante huella SHA-256 no reversible.
 */
@Injectable()
export class WompiAuthService {
  private readonly logger = new Logger(WompiAuthService.name);
  private readonly httpClient: WompiAuthHttpClient;
  private readonly clock: WompiAuthClock;
  private readonly refreshMarginSeconds: number;
  private readonly audience: string;
  private readonly scope: string;

  private cachedToken: WompiCachedToken | null = null;
  private inFlightTokenPromise: Promise<WompiCachedToken> | null = null;
  private cacheEpoch = 0;

  constructor(
    private readonly wompiConfig: WompiConfigService,
    @Optional()
    @Inject(WOMPI_AUTH_HTTP_CLIENT)
    httpClient?: WompiAuthHttpClient,
    @Optional()
    @Inject(WOMPI_AUTH_CLOCK)
    clock?: WompiAuthClock,
    @Optional()
    @Inject(WOMPI_AUTH_OPTIONS)
    options?: WompiAuthServiceOptions,
  ) {
    this.httpClient = httpClient ?? new NativeFetchWompiAuthHttpClient();
    this.clock = clock ?? DEFAULT_CLOCK;

    const rawMargin =
      options?.refreshMarginSeconds ??
      WOMPI_OAUTH_CONSTANTS.DEFAULT_REFRESH_MARGIN_SECONDS;
    this.refreshMarginSeconds =
      Number.isFinite(rawMargin) && rawMargin >= 0
        ? rawMargin
        : WOMPI_OAUTH_CONSTANTS.DEFAULT_REFRESH_MARGIN_SECONDS;

    this.audience = options?.audience || WOMPI_OAUTH_CONSTANTS.AUDIENCE;
    this.scope = options?.scope || WOMPI_OAUTH_CONSTANTS.SCOPE;
  }

  /**
   * Obtiene un `access_token` vigente desde caché o solicitando uno nuevo vía single-flight.
   * Falla de forma controlada si `WOMPI_ENABLED=false`.
   */
  public async getAccessToken(): Promise<string> {
    const token = await this.resolveTokenRecord();
    return token.accessToken;
  }

  /**
   * Retorna el valor normalizado del encabezado `Authorization` (`Bearer <token>`).
   */
  public async getAuthorizationHeader(): Promise<string> {
    const token = await this.resolveTokenRecord();
    return `${token.tokenType} ${token.accessToken}`;
  }

  /**
   * Invalida de forma segura el token cacheado. Si se indica `failedToken` y otro
   * flujo concurrente ya renovó el token, evita invalidar el nuevo token vigente.
   */
  public invalidateToken(failedToken?: string): boolean {
    if (!this.cachedToken) {
      return false;
    }
    if (
      failedToken !== undefined &&
      this.cachedToken.accessToken !== failedToken
    ) {
      return false;
    }
    this.cachedToken = null;
    this.logger.warn(
      'Token OAuth de Wompi invalidado en caché por respuesta no autorizada o expiración.',
    );
    return true;
  }

  /**
   * Maneja un `401` confirmado por un consumidor HTTP:
   * - Si otro hilo ya renovó el token (`cached.accessToken !== failedToken`),
   *   retorna el nuevo token vigente sin disparar otra petición OAuth.
   * - Caso contrario, invalida el token fallido y fuerza una única renovación.
   */
  public async refreshAfterUnauthorized(failedToken: string): Promise<string> {
    this.assertWompiEnabled();

    const fingerprint = this.getCurrentCredentialFingerprint();
    const now = this.clock.now();

    if (
      this.cachedToken &&
      this.cachedToken.credentialFingerprint === fingerprint &&
      this.cachedToken.accessToken !== failedToken &&
      now < this.cachedToken.refreshAtMs
    ) {
      return this.cachedToken.accessToken;
    }

    this.invalidateToken(failedToken);
    const refreshed = await this.resolveTokenRecord();
    return refreshed.accessToken;
  }

  /**
   * Ejecuta una operación HTTP protegida por Bearer Token aplicando como máximo
   * una única renovación si el consumidor reporta un `401` confirmado.
   * Impide bucles infinitos ante respuestas `401` consecutivas.
   */
  public async executeWithBearerToken<T>(
    operation: (authorizationHeader: string, accessToken: string) => Promise<T>,
    isUnauthorizedError: (
      error: unknown,
    ) => boolean = defaultIsUnauthorizedError,
  ): Promise<T> {
    const firstToken = await this.getAccessToken();
    try {
      return await operation(`Bearer ${firstToken}`, firstToken);
    } catch (firstError) {
      if (!isUnauthorizedError(firstError)) {
        throw firstError;
      }

      const refreshedToken = await this.refreshAfterUnauthorized(firstToken);
      try {
        return await operation(`Bearer ${refreshedToken}`, refreshedToken);
      } catch (secondError) {
        if (isUnauthorizedError(secondError)) {
          throw new WompiAuthError(
            WompiAuthErrorCode.WOMPI_AUTH_UNAUTHORIZED_RETRY_EXHAUSTED,
            'Wompi rechazó nuevamente la petición con HTTP 401 después de renovar el token OAuth.',
            { httpStatus: 401, retryable: false },
          );
        }
        throw secondError;
      }
    }
  }

  /**
   * Limpia por completo la caché en memoria (procedimiento de rotación de credenciales).
   */
  public clearCache(): void {
    this.cacheEpoch += 1;
    this.cachedToken = null;
    this.inFlightTokenPromise = null;
    this.logger.log('Caché de token OAuth de Wompi reiniciada.');
  }

  /**
   * Indica si actualmente existe un token válido en caché para el instante actual del reloj.
   */
  public hasValidCachedToken(): boolean {
    if (!this.wompiConfig.isEnabled() || !this.cachedToken) {
      return false;
    }
    const fingerprint = this.getCurrentCredentialFingerprint();
    return (
      this.cachedToken.credentialFingerprint === fingerprint &&
      this.clock.now() < this.cachedToken.refreshAtMs
    );
  }

  private assertWompiEnabled(): void {
    if (!this.wompiConfig.isEnabled()) {
      throw new WompiAuthError(
        WompiAuthErrorCode.WOMPI_DISABLED,
        'La integración con Wompi está deshabilitada (WOMPI_ENABLED=false); no se permite solicitar tokens OAuth.',
        { retryable: false },
      );
    }
  }

  private getCurrentCredentialFingerprint(): string {
    const { clientId, clientSecret } =
      this.wompiConfig.getOAuthClientCredentials();
    return crypto
      .createHash('sha256')
      .update(`${clientId}\0${clientSecret}`)
      .digest('hex');
  }

  private async resolveTokenRecord(): Promise<WompiCachedToken> {
    this.assertWompiEnabled();

    const fingerprint = this.getCurrentCredentialFingerprint();
    const now = this.clock.now();

    if (this.cachedToken) {
      if (this.cachedToken.credentialFingerprint !== fingerprint) {
        // Detección automática de rotación de credenciales sin reiniciar proceso
        this.clearCache();
      } else if (now < this.cachedToken.refreshAtMs) {
        return this.cachedToken;
      }
    }

    if (!this.inFlightTokenPromise) {
      const epochAtStart = this.cacheEpoch;
      this.inFlightTokenPromise = this.requestNewToken(
        fingerprint,
        epochAtStart,
      ).finally(() => {
        if (this.cacheEpoch === epochAtStart) {
          this.inFlightTokenPromise = null;
        }
      });
    }

    return this.inFlightTokenPromise;
  }

  private async requestNewToken(
    credentialFingerprint: string,
    epochAtStart: number,
  ): Promise<WompiCachedToken> {
    const { tokenUrl } = this.wompiConfig.getEndpoints();
    const { clientId, clientSecret } =
      this.wompiConfig.getOAuthClientCredentials();
    const { httpTimeoutMs } = this.wompiConfig.getTimings();

    // Garantizar que ningún secreto viaje en query string de la URL
    const parsedUrl = new URL(tokenUrl);
    if (parsedUrl.search) {
      throw new WompiAuthError(
        WompiAuthErrorCode.WOMPI_AUTH_INVALID_CREDENTIALS,
        'La URL del endpoint de token OAuth no puede contener parámetros en query string.',
        { retryable: false },
      );
    }

    const formBody = new URLSearchParams({
      grant_type: WOMPI_OAUTH_CONSTANTS.GRANT_TYPE,
      client_id: clientId,
      client_secret: clientSecret,
      audience: this.audience,
      scope: this.scope,
    }).toString();

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), httpTimeoutMs);

    let response: WompiAuthHttpResponse;
    try {
      response = await this.httpClient.postForm({
        url: tokenUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: formBody,
        signal: controller.signal,
      });
    } catch (err: any) {
      if (
        err?.name === 'AbortError' ||
        err?.name === 'TimeoutError' ||
        controller.signal.aborted
      ) {
        throw new WompiAuthError(
          WompiAuthErrorCode.WOMPI_AUTH_TIMEOUT,
          `Tiempo de espera agotado (${httpTimeoutMs} ms) al autenticar contra el servidor OAuth de Wompi.`,
          { retryable: true },
        );
      }

      const safeDetail = sanitizeOAuthText(
        err?.message || 'Error de transporte de red',
        [clientId, clientSecret],
      );
      throw new WompiAuthError(
        WompiAuthErrorCode.WOMPI_AUTH_TRANSPORT_ERROR,
        `Error de red al contactar el servidor OAuth de Wompi: ${safeDetail}`,
        { retryable: true },
      );
    } finally {
      clearTimeout(timeoutHandle);
    }

    if (!response.ok) {
      if (
        response.status === 400 ||
        response.status === 401 ||
        response.status === 403
      ) {
        throw new WompiAuthError(
          WompiAuthErrorCode.WOMPI_AUTH_INVALID_CREDENTIALS,
          `El servidor OAuth de Wompi rechazó las credenciales o solicitud (HTTP ${response.status}).`,
          { httpStatus: response.status, retryable: false },
        );
      }

      throw new WompiAuthError(
        WompiAuthErrorCode.WOMPI_AUTH_UNAVAILABLE,
        `El servidor OAuth de Wompi respondió con estado HTTP inesperado (${response.status}).`,
        {
          httpStatus: response.status,
          retryable: response.status >= 500 || response.status === 429,
        },
      );
    }

    let rawText: string;
    try {
      rawText = await response.text();
    } catch {
      throw new WompiAuthError(
        WompiAuthErrorCode.WOMPI_AUTH_INVALID_RESPONSE,
        'No fue posible leer el cuerpo de la respuesta OAuth de Wompi.',
        { retryable: true },
      );
    }

    const parsed = this.parseAndValidateTokenResponse(rawText, [
      clientId,
      clientSecret,
    ]);

    const issuedAtMs = this.clock.now();
    const expiresInMs = parsed.expires_in * 1000;
    const configuredMarginMs = this.refreshMarginSeconds * 1000;
    const effectiveMarginMs =
      expiresInMs <= configuredMarginMs
        ? Math.floor(expiresInMs * 0.2)
        : configuredMarginMs;

    const expiresAtMs = issuedAtMs + expiresInMs;
    const refreshAtMs = expiresAtMs - effectiveMarginMs;

    const record: WompiCachedToken = Object.freeze({
      accessToken: parsed.access_token.trim(),
      tokenType: 'Bearer',
      expiresAtMs,
      refreshAtMs,
      issuedAtMs,
      credentialFingerprint,
    });

    if (epochAtStart === this.cacheEpoch) {
      this.cachedToken = record;
    }

    this.logger.log(
      `Token OAuth de Wompi emitido correctamente (expires_in=${parsed.expires_in}s).`,
    );

    return record;
  }

  private parseAndValidateTokenResponse(
    rawText: string,
    secretsToScrub: readonly string[],
  ): WompiOAuthTokenResponse {
    let payload: unknown;
    try {
      payload = JSON.parse(rawText);
    } catch {
      throw new WompiAuthError(
        WompiAuthErrorCode.WOMPI_AUTH_INVALID_RESPONSE,
        'La respuesta del servidor OAuth de Wompi no es un JSON válido.',
        { retryable: false },
      );
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new WompiAuthError(
        WompiAuthErrorCode.WOMPI_AUTH_INVALID_RESPONSE,
        'La respuesta OAuth de Wompi debe ser un objeto JSON.',
        { retryable: false },
      );
    }

    const obj = payload as Record<string, unknown>;
    const rawToken = obj.access_token;
    if (typeof rawToken !== 'string' || rawToken.trim().length === 0) {
      throw new WompiAuthError(
        WompiAuthErrorCode.WOMPI_AUTH_INVALID_RESPONSE,
        sanitizeOAuthText(
          'La respuesta OAuth de Wompi no contiene un access_token utilizable.',
          secretsToScrub,
        ),
        { retryable: false },
      );
    }

    const rawType = obj.token_type;
    if (
      typeof rawType !== 'string' ||
      rawType.trim().toLowerCase() !== 'bearer'
    ) {
      throw new WompiAuthError(
        WompiAuthErrorCode.WOMPI_AUTH_INVALID_RESPONSE,
        'La respuesta OAuth de Wompi contiene un token_type inválido (se esperaba Bearer).',
        { retryable: false },
      );
    }

    const rawExpiresIn = obj.expires_in;
    if (
      typeof rawExpiresIn !== 'number' ||
      !Number.isFinite(rawExpiresIn) ||
      rawExpiresIn <= 0
    ) {
      throw new WompiAuthError(
        WompiAuthErrorCode.WOMPI_AUTH_INVALID_RESPONSE,
        'La respuesta OAuth de Wompi contiene un expires_in inválido (debe ser número finito positivo en segundos).',
        { retryable: false },
      );
    }

    return {
      access_token: rawToken.trim(),
      token_type: 'Bearer',
      expires_in: rawExpiresIn,
      scope: typeof obj.scope === 'string' ? obj.scope : undefined,
    };
  }
}

function defaultIsUnauthorizedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as Record<string, any>;
  return (
    err.status === 401 ||
    err.statusCode === 401 ||
    err.httpStatus === 401 ||
    err.response?.status === 401
  );
}
