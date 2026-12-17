import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import {
  collectAllowedFrontendOrigins,
  collectAllowedWebhookOrigins,
  hasTestCredentialMarkers,
  isPlaceholderOrBlankSecret,
  parseStrictEnvBoolean,
  parseStrictEnvInteger,
  validateIrisEndpointUrl,
  validateOfficialWompiUrl,
  WOMPI_DEFAULT_API_URL,
  WOMPI_DEFAULT_TOKEN_URL,
  WompiEnvironment,
  WOMPI_OFFICIAL_API_HOSTS,
  WOMPI_OFFICIAL_TOKEN_HOSTS,
  WOMPI_TIMING_BOUNDS,
} from './wompi-env.validators';

export interface WompiEndpointsConfig {
  readonly apiUrl: string;
  readonly tokenUrl: string;
}

export interface WompiIrisUrlsConfig {
  readonly webhookUrl: string | null;
  readonly redirectUrl: string | null;
  readonly returnUrl: string | null;
}

export interface WompiTimingsConfig {
  readonly reservationTtlMinutes: number;
  readonly reconciliationMarginMinutes: number;
  readonly httpTimeoutMs: number;
}

export interface WompiCommercialPaymentFormsConfig {
  readonly allowCard: boolean;
  readonly allowPuntosAgricola: boolean;
  readonly allowCuotasAgricola: boolean;
  readonly allowBitcoin: boolean;
  readonly allowQuickpay: boolean;
}

interface InternalWompiCredentials {
  readonly clientId: string | null;
  readonly clientSecret: string | null;
  readonly webhookSecret: string | null;
}

interface InternalWompiSnapshot {
  readonly enabled: boolean;
  readonly environment: WompiEnvironment;
  readonly allowSandboxInProd: boolean;
  readonly payAtStoreEnabled: boolean;
  readonly expectedAppId: string | null;
  readonly maxInstallments: number | null;
  readonly capabilitiesCacheTtlSeconds: number;
  readonly webhookRetentionDays: number;
  readonly endpoints: WompiEndpointsConfig;
  readonly irisUrls: WompiIrisUrlsConfig;
  readonly timings: WompiTimingsConfig;
  readonly commercialForms: WompiCommercialPaymentFormsConfig;
  readonly credentials: InternalWompiCredentials;
}

/**
 * Servicio centralizado de configuración tipada y de solo lectura para Wompi El Salvador.
 *
 * Garantías de seguridad:
 * - Todas las URLs, banderas y tiempos provienen exclusivamente de variables de entorno.
 * - La instantánea interna queda congelada (Object.freeze) desde la inicialización,
 *   impidiendo mutaciones desde DTOs, headers, query params o peticiones públicas.
 * - Nunca expone secretos en mensajes de error ni en serialización JSON.
 */
@Injectable()
export class WompiConfigService {
  private readonly snapshot: InternalWompiSnapshot;

  constructor(
    @Optional()
    private readonly configService?: ConfigService,
  ) {
    this.snapshot = this.buildAndValidateSnapshot();
  }

  private readEnv(key: string): unknown {
    return this.configService?.get<unknown>(key);
  }

  private readStringEnv(key: string): string | undefined {
    const raw = this.readEnv(key);
    if (typeof raw !== 'string') {
      return undefined;
    }
    const trimmed = raw.trim();
    return trimmed === '' ? undefined : trimmed;
  }

  private buildAndValidateSnapshot(): InternalWompiSnapshot {
    const rawEnabled = parseStrictEnvBoolean(
      this.readEnv('WOMPI_ENABLED'),
      false,
    );
    if (typeof rawEnabled !== 'boolean') {
      throw new Error(
        'Configuración Wompi inválida: WOMPI_ENABLED debe ser estrictamente "true" o "false"',
      );
    }
    const enabled = rawEnabled;

    const rawEnv = this.readStringEnv('WOMPI_ENV')?.toLowerCase();
    const environment: WompiEnvironment =
      rawEnv === undefined
        ? WompiEnvironment.TEST
        : rawEnv === WompiEnvironment.PRODUCTION
          ? WompiEnvironment.PRODUCTION
          : rawEnv === WompiEnvironment.TEST
            ? WompiEnvironment.TEST
            : (() => {
                throw new Error(
                  'Configuración Wompi inválida: WOMPI_ENV debe ser "test" o "production"',
                );
              })();

    const allowSandboxInProdRaw = parseStrictEnvBoolean(
      this.readEnv('WOMPI_ALLOW_SANDBOX_IN_PROD'),
      false,
    );
    if (typeof allowSandboxInProdRaw !== 'boolean') {
      throw new Error(
        'Configuración Wompi inválida: WOMPI_ALLOW_SANDBOX_IN_PROD debe ser "true" o "false"',
      );
    }

    const payAtStoreRaw =
      this.readEnv('ECOMMERCE_PAY_AT_STORE_ENABLED') ??
      this.readEnv('ECOMMERCE_ALLOW_PAY_AT_STORE');
    const payAtStoreEnabled = parseStrictEnvBoolean(payAtStoreRaw, false);
    if (typeof payAtStoreEnabled !== 'boolean') {
      throw new Error(
        'Configuración Wompi inválida: ECOMMERCE_PAY_AT_STORE_ENABLED debe ser "true" o "false"',
      );
    }

    const apiUrl = (
      this.readStringEnv('WOMPI_API_URL') || WOMPI_DEFAULT_API_URL
    ).replace(/\/+$/, '');
    const tokenUrl =
      this.readStringEnv('WOMPI_TOKEN_URL') || WOMPI_DEFAULT_TOKEN_URL;

    const apiUrlErr = validateOfficialWompiUrl(
      apiUrl,
      WOMPI_OFFICIAL_API_HOSTS,
      'WOMPI_API_URL',
    );
    if (apiUrlErr) {
      throw new Error(`Configuración Wompi inválida: ${apiUrlErr}`);
    }

    const tokenUrlErr = validateOfficialWompiUrl(
      tokenUrl,
      WOMPI_OFFICIAL_TOKEN_HOSTS,
      'WOMPI_TOKEN_URL',
    );
    if (tokenUrlErr) {
      throw new Error(`Configuración Wompi inválida: ${tokenUrlErr}`);
    }

    const reservationTtlMinutes = parseStrictEnvInteger(
      this.readEnv('WOMPI_RESERVATION_TTL_MINUTES'),
      WOMPI_TIMING_BOUNDS.RESERVATION_TTL_MINUTES.default,
    );
    if (
      typeof reservationTtlMinutes !== 'number' ||
      !Number.isInteger(reservationTtlMinutes) ||
      reservationTtlMinutes < WOMPI_TIMING_BOUNDS.RESERVATION_TTL_MINUTES.min ||
      reservationTtlMinutes > WOMPI_TIMING_BOUNDS.RESERVATION_TTL_MINUTES.max
    ) {
      throw new Error(
        `Configuración Wompi inválida: WOMPI_RESERVATION_TTL_MINUTES debe ser un entero entre ${WOMPI_TIMING_BOUNDS.RESERVATION_TTL_MINUTES.min} y ${WOMPI_TIMING_BOUNDS.RESERVATION_TTL_MINUTES.max}`,
      );
    }

    const rawGrace =
      this.readEnv('WOMPI_LINK_GRACE_MINUTES') ??
      this.readEnv('WOMPI_RECONCILIATION_MARGIN_MINUTES');
    const reconciliationMarginMinutes = parseStrictEnvInteger(
      rawGrace,
      WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.default,
    );
    if (
      typeof reconciliationMarginMinutes !== 'number' ||
      !Number.isInteger(reconciliationMarginMinutes) ||
      reconciliationMarginMinutes <
        WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.min ||
      reconciliationMarginMinutes > WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.max
    ) {
      throw new Error(
        `Configuración Wompi inválida: WOMPI_LINK_GRACE_MINUTES debe ser un entero entre ${WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.min} y ${WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.max}`,
      );
    }

    if (reconciliationMarginMinutes >= reservationTtlMinutes) {
      throw new Error(
        'Configuración Wompi inválida: WOMPI_LINK_GRACE_MINUTES debe ser estrictamente menor que WOMPI_RESERVATION_TTL_MINUTES',
      );
    }

    const httpTimeoutMs = parseStrictEnvInteger(
      this.readEnv('WOMPI_HTTP_TIMEOUT_MS'),
      WOMPI_TIMING_BOUNDS.HTTP_TIMEOUT_MS.default,
    );
    if (
      typeof httpTimeoutMs !== 'number' ||
      !Number.isInteger(httpTimeoutMs) ||
      httpTimeoutMs < WOMPI_TIMING_BOUNDS.HTTP_TIMEOUT_MS.min ||
      httpTimeoutMs > WOMPI_TIMING_BOUNDS.HTTP_TIMEOUT_MS.max
    ) {
      throw new Error(
        `Configuración Wompi inválida: WOMPI_HTTP_TIMEOUT_MS debe ser un entero entre ${WOMPI_TIMING_BOUNDS.HTTP_TIMEOUT_MS.min} y ${WOMPI_TIMING_BOUNDS.HTTP_TIMEOUT_MS.max}`,
      );
    }

    const allowCard = this.readStrictBoolFlag('WOMPI_ALLOW_CARD', true);
    const allowPuntosAgricola = this.readStrictBoolFlag(
      'WOMPI_ALLOW_PUNTOS_AGRICOLA',
      false,
    );
    const allowCuotasAgricola = this.readStrictBoolFlag(
      'WOMPI_ALLOW_CUOTAS_AGRICOLA',
      false,
    );
    const allowBitcoin = this.readStrictBoolFlag('WOMPI_ALLOW_BITCOIN', false);
    const allowQuickpay = this.readStrictBoolFlag(
      'WOMPI_ALLOW_QUICKPAY',
      false,
    );

    const expectedAppId = this.readStringEnv('WOMPI_EXPECTED_APP_ID') ?? null;

    const rawMaxInstallments = this.readEnv('WOMPI_MAX_INSTALLMENTS');
    let maxInstallments: number | null = null;
    const hasMaxInstallments =
      typeof rawMaxInstallments === 'number' ||
      (typeof rawMaxInstallments === 'string' &&
        rawMaxInstallments.trim() !== '');
    if (hasMaxInstallments) {
      const parsedInstallments = parseStrictEnvInteger(rawMaxInstallments, 0);
      if (
        typeof parsedInstallments !== 'number' ||
        !Number.isInteger(parsedInstallments) ||
        parsedInstallments < WOMPI_TIMING_BOUNDS.MAX_INSTALLMENTS.min ||
        parsedInstallments > WOMPI_TIMING_BOUNDS.MAX_INSTALLMENTS.max
      ) {
        throw new Error(
          `Configuración Wompi inválida: WOMPI_MAX_INSTALLMENTS debe ser un entero entre ${WOMPI_TIMING_BOUNDS.MAX_INSTALLMENTS.min} y ${WOMPI_TIMING_BOUNDS.MAX_INSTALLMENTS.max}`,
        );
      }
      maxInstallments = parsedInstallments;
    }

    const capabilitiesCacheTtlSeconds = parseStrictEnvInteger(
      this.readEnv('WOMPI_CAPABILITIES_CACHE_TTL_SECONDS'),
      WOMPI_TIMING_BOUNDS.CAPABILITIES_CACHE_TTL_SECONDS.default,
    );
    if (
      typeof capabilitiesCacheTtlSeconds !== 'number' ||
      !Number.isInteger(capabilitiesCacheTtlSeconds) ||
      capabilitiesCacheTtlSeconds <
        WOMPI_TIMING_BOUNDS.CAPABILITIES_CACHE_TTL_SECONDS.min ||
      capabilitiesCacheTtlSeconds >
        WOMPI_TIMING_BOUNDS.CAPABILITIES_CACHE_TTL_SECONDS.max
    ) {
      throw new Error(
        `Configuración Wompi inválida: WOMPI_CAPABILITIES_CACHE_TTL_SECONDS debe ser un entero entre ${WOMPI_TIMING_BOUNDS.CAPABILITIES_CACHE_TTL_SECONDS.min} y ${WOMPI_TIMING_BOUNDS.CAPABILITIES_CACHE_TTL_SECONDS.max}`,
      );
    }

    const webhookRetentionDays = parseStrictEnvInteger(
      this.readEnv('WOMPI_WEBHOOK_RETENTION_DAYS'),
      WOMPI_TIMING_BOUNDS.WEBHOOK_RETENTION_DAYS.default,
    );
    if (
      typeof webhookRetentionDays !== 'number' ||
      !Number.isInteger(webhookRetentionDays) ||
      webhookRetentionDays < WOMPI_TIMING_BOUNDS.WEBHOOK_RETENTION_DAYS.min ||
      webhookRetentionDays > WOMPI_TIMING_BOUNDS.WEBHOOK_RETENTION_DAYS.max
    ) {
      throw new Error(
        `Configuración Wompi inválida: WOMPI_WEBHOOK_RETENTION_DAYS debe ser un entero entre ${WOMPI_TIMING_BOUNDS.WEBHOOK_RETENTION_DAYS.min} y ${WOMPI_TIMING_BOUNDS.WEBHOOK_RETENTION_DAYS.max}`,
      );
    }

    const clientId = this.readStringEnv('WOMPI_CLIENT_ID') ?? null;
    const clientSecret = this.readStringEnv('WOMPI_CLIENT_SECRET') ?? null;
    const webhookSecret = this.readStringEnv('WOMPI_WEBHOOK_SECRET') ?? null;
    const webhookUrl = this.readStringEnv('WOMPI_WEBHOOK_URL') ?? null;
    const redirectUrl = this.readStringEnv('WOMPI_REDIRECT_URL') ?? null;
    const returnUrl = this.readStringEnv('WOMPI_RETURN_URL') ?? null;

    const isProductionApp =
      (this.readStringEnv('NODE_ENV') || '').toLowerCase() === 'production';
    const isProductionWompi = environment === WompiEnvironment.PRODUCTION;

    if (enabled) {
      if (isPlaceholderOrBlankSecret(clientId)) {
        throw new Error(
          'Configuración Wompi inválida: WOMPI_CLIENT_ID es requerido cuando WOMPI_ENABLED=true',
        );
      }
      if (isPlaceholderOrBlankSecret(clientSecret)) {
        throw new Error(
          'Configuración Wompi inválida: WOMPI_CLIENT_SECRET es requerido cuando WOMPI_ENABLED=true',
        );
      }
      if (isProductionApp && !isProductionWompi && !allowSandboxInProdRaw) {
        throw new Error(
          'Configuración Wompi inválida: no se permite NODE_ENV=production con WOMPI_ENV=test sin WOMPI_ALLOW_SANDBOX_IN_PROD=true',
        );
      }
      if (isProductionWompi) {
        if (hasTestCredentialMarkers(clientId)) {
          throw new Error(
            'Configuración Wompi inválida: WOMPI_CLIENT_ID contiene marcadores de prueba no permitidos en producción',
          );
        }
        if (hasTestCredentialMarkers(clientSecret)) {
          throw new Error(
            'Configuración Wompi inválida: WOMPI_CLIENT_SECRET contiene marcadores de prueba no permitidos en producción',
          );
        }
        if (apiUrl.toLowerCase().includes('sandbox.')) {
          throw new Error(
            'Configuración Wompi inválida: WOMPI_API_URL no puede usar sandbox en WOMPI_ENV=production',
          );
        }
      }

      const envBag: Record<string, unknown> = {
        APP_BASE_URL: this.readEnv('APP_BASE_URL'),
        APP_URL: this.readEnv('APP_URL'),
        RENDER_EXTERNAL_URL: this.readEnv('RENDER_EXTERNAL_URL'),
        RENDER_EXTERNAL_HOSTNAME: this.readEnv('RENDER_EXTERNAL_HOSTNAME'),
        CORS_ORIGINS: this.readEnv('CORS_ORIGINS'),
        WOMPI_ALLOWED_RETURN_ORIGINS: this.readEnv(
          'WOMPI_ALLOWED_RETURN_ORIGINS',
        ),
      };
      const allowedWebhookOrigins = collectAllowedWebhookOrigins(envBag);
      const allowedFrontendOrigins = collectAllowedFrontendOrigins(envBag);

      const webhookErr = validateIrisEndpointUrl(webhookUrl, {
        variableName: 'WOMPI_WEBHOOK_URL',
        isProductionApp,
        isProductionWompi,
        allowedOrigins: allowedWebhookOrigins,
        requiredPathSubstring: '/payments/wompi/webhook',
      });
      if (webhookErr) {
        throw new Error(`Configuración Wompi inválida: ${webhookErr}`);
      }

      const redirectErr = validateIrisEndpointUrl(redirectUrl, {
        variableName: 'WOMPI_REDIRECT_URL',
        isProductionApp,
        isProductionWompi,
        allowedOrigins: allowedFrontendOrigins,
      });
      if (redirectErr) {
        throw new Error(`Configuración Wompi inválida: ${redirectErr}`);
      }

      const returnErr = validateIrisEndpointUrl(returnUrl, {
        variableName: 'WOMPI_RETURN_URL',
        isProductionApp,
        isProductionWompi,
        allowedOrigins: allowedFrontendOrigins,
      });
      if (returnErr) {
        throw new Error(`Configuración Wompi inválida: ${returnErr}`);
      }
    }

    return Object.freeze({
      enabled,
      environment,
      allowSandboxInProd: allowSandboxInProdRaw,
      payAtStoreEnabled,
      expectedAppId,
      maxInstallments,
      capabilitiesCacheTtlSeconds,
      webhookRetentionDays,
      endpoints: Object.freeze({ apiUrl, tokenUrl }),
      irisUrls: Object.freeze({ webhookUrl, redirectUrl, returnUrl }),
      timings: Object.freeze({
        reservationTtlMinutes,
        reconciliationMarginMinutes,
        httpTimeoutMs,
      }),
      commercialForms: Object.freeze({
        allowCard,
        allowPuntosAgricola,
        allowCuotasAgricola,
        allowBitcoin,
        allowQuickpay,
      }),
      credentials: Object.freeze({
        clientId,
        clientSecret,
        webhookSecret,
      }),
    });
  }

  private readStrictBoolFlag(key: string, defaultValue: boolean): boolean {
    const parsed = parseStrictEnvBoolean(this.readEnv(key), defaultValue);
    if (typeof parsed !== 'boolean') {
      throw new Error(
        `Configuración Wompi inválida: ${key} debe ser estrictamente "true" o "false"`,
      );
    }
    return parsed;
  }

  public isEnabled(): boolean {
    return this.snapshot.enabled;
  }

  public getEnvironment(): WompiEnvironment {
    return this.snapshot.environment;
  }

  public isProductionEnvironment(): boolean {
    return this.snapshot.environment === WompiEnvironment.PRODUCTION;
  }

  /**
   * Valor esperado de `estaProductivo` / `EsProductiva` en transacciones Wompi
   * según el ambiente configurado (`BE-WOMPI-05` / `18` / `24`).
   */
  public getExpectedEstaProductivo(): boolean {
    return this.isProductionEnvironment();
  }

  public isPayAtStoreEnabled(): boolean {
    return this.snapshot.payAtStoreEnabled;
  }

  public getEndpoints(): WompiEndpointsConfig {
    return this.snapshot.endpoints;
  }

  public getIrisUrls(): WompiIrisUrlsConfig {
    return this.snapshot.irisUrls;
  }

  public getTimings(): WompiTimingsConfig {
    return this.snapshot.timings;
  }

  public getCommercialPaymentForms(): WompiCommercialPaymentFormsConfig {
    return this.snapshot.commercialForms;
  }

  public getAllowedFormasPago(): readonly string[] {
    const forms: string[] = [];
    const cfg = this.snapshot.commercialForms;
    if (cfg.allowCard) forms.push('Tarjeta');
    if (cfg.allowPuntosAgricola) forms.push('PuntosAgricola');
    if (cfg.allowCuotasAgricola) forms.push('CuotasAgricola');
    if (cfg.allowBitcoin) forms.push('Bitcoin');
    if (cfg.allowQuickpay) forms.push('QuickPay');
    return Object.freeze(forms);
  }

  public getExpectedAppId(): string | null {
    return this.snapshot.expectedAppId;
  }

  public getMaxInstallments(): number | null {
    return this.snapshot.maxInstallments;
  }

  public getCapabilitiesCacheTtlSeconds(): number {
    return this.snapshot.capabilitiesCacheTtlSeconds;
  }

  public getWebhookRetentionDays(): number {
    return this.snapshot.webhookRetentionDays;
  }

  /**
   * Huella SHA-256 no reversible que identifica las credenciales, ambiente y
   * política comercial vigente sin exponer `clientSecret` ni `clientId`.
   */
  public getCapabilitiesCacheFingerprint(): string {
    return crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          enabled: this.snapshot.enabled,
          environment: this.snapshot.environment,
          apiUrl: this.snapshot.endpoints.apiUrl,
          expectedAppId: this.snapshot.expectedAppId,
          clientId: this.snapshot.credentials.clientId,
          clientSecret: this.snapshot.credentials.clientSecret,
          commercialForms: this.snapshot.commercialForms,
          maxInstallments: this.snapshot.maxInstallments,
        }),
      )
      .digest('hex');
  }

  public getCredentialsPresence(): Readonly<{
    hasClientId: boolean;
    hasClientSecret: boolean;
    hasWebhookSecret: boolean;
  }> {
    return Object.freeze({
      hasClientId: Boolean(this.snapshot.credentials.clientId),
      hasClientSecret: Boolean(this.snapshot.credentials.clientSecret),
      hasWebhookSecret: Boolean(this.snapshot.credentials.webhookSecret),
    });
  }

  /**
   * Retorna las credenciales OAuth exclusivamente cuando Wompi está habilitado.
   * Uso reservado para el cliente OAuth interno (`BE-WOMPI-03`).
   */
  public getOAuthClientCredentials(): Readonly<{
    clientId: string;
    clientSecret: string;
  }> {
    if (!this.snapshot.enabled) {
      throw new Error(
        'No se pueden leer credenciales OAuth de Wompi cuando WOMPI_ENABLED=false',
      );
    }
    if (
      !this.snapshot.credentials.clientId ||
      !this.snapshot.credentials.clientSecret
    ) {
      throw new Error(
        'Credenciales OAuth de Wompi no configuradas (WOMPI_CLIENT_ID / WOMPI_CLIENT_SECRET)',
      );
    }
    return Object.freeze({
      clientId: this.snapshot.credentials.clientId,
      clientSecret: this.snapshot.credentials.clientSecret,
    });
  }

  /**
   * Retorna el secreto de verificación de firma HMAC-SHA256 de webhooks por ambiente.
   * Prioriza `WOMPI_WEBHOOK_SECRET` y usa `WOMPI_CLIENT_SECRET` como respaldo explícito.
   */
  public getWebhookVerificationSecret(): string {
    if (!this.snapshot.enabled) {
      throw new Error(
        'No se puede verificar firma de webhook Wompi cuando WOMPI_ENABLED=false',
      );
    }
    const secret =
      this.snapshot.credentials.webhookSecret ||
      this.snapshot.credentials.clientSecret;
    if (!secret) {
      throw new Error(
        'Secreto de webhook Wompi no configurado (WOMPI_WEBHOOK_SECRET / WOMPI_CLIENT_SECRET)',
      );
    }
    return secret;
  }

  public toJSON() {
    return {
      enabled: this.snapshot.enabled,
      environment: this.snapshot.environment,
      expectedEstaProductivo: this.getExpectedEstaProductivo(),
      payAtStoreEnabled: this.snapshot.payAtStoreEnabled,
      endpoints: this.snapshot.endpoints,
      irisUrls: this.snapshot.irisUrls,
      timings: this.snapshot.timings,
      commercialForms: this.snapshot.commercialForms,
      credentials: this.getCredentialsPresence(),
    };
  }
}
