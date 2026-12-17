export const WOMPI_AUTH_HTTP_CLIENT = 'WOMPI_AUTH_HTTP_CLIENT';
export const WOMPI_AUTH_CLOCK = 'WOMPI_AUTH_CLOCK';
export const WOMPI_AUTH_OPTIONS = 'WOMPI_AUTH_OPTIONS';

/**
 * Constantes oficiales de solicitud OAuth 2.0 Client Credentials para Wompi El Salvador.
 * Centralizadas para facilitar ajustes menores al validar credenciales reales en BE-WOMPI-39.
 */
export const WOMPI_OAUTH_CONSTANTS = Object.freeze({
  GRANT_TYPE: 'client_credentials',
  AUDIENCE: 'wompi_api',
  SCOPE: 'wompi_api',
  DEFAULT_REFRESH_MARGIN_SECONDS: 60,
});

export interface WompiAuthClock {
  now(): number;
}

export interface WompiAuthHttpRequest {
  readonly url: string;
  readonly method: 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal: AbortSignal;
}

export interface WompiAuthHttpResponse {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
}

export interface WompiAuthHttpClient {
  postForm(request: WompiAuthHttpRequest): Promise<WompiAuthHttpResponse>;
}

export interface WompiOAuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  scope?: string;
}

export interface WompiCachedToken {
  readonly accessToken: string;
  readonly tokenType: 'Bearer';
  readonly expiresAtMs: number;
  readonly refreshAtMs: number;
  readonly issuedAtMs: number;
  readonly credentialFingerprint: string;
}

export interface WompiAuthServiceOptions {
  /** Margen anticipado de renovación en segundos (por defecto 60s). */
  readonly refreshMarginSeconds?: number;
  /** Parámetro audience OAuth 2.0 (por defecto 'wompi_api'). */
  readonly audience?: string;
  /** Parámetro scope OAuth 2.0 (por defecto 'wompi_api'). */
  readonly scope?: string;
}
