import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { WompiConfigService } from '../config/wompi-config.service';
import { WompiAplicativoResponse } from '../contracts/wompi-external.dtos';
import { WompiHttpClient } from '../http/wompi-http.client';
import { WompiApiError } from '../http/wompi-api.errors';
import {
  WompiCapabilitiesError,
  WompiCapabilitiesErrorCode,
} from './wompi-capabilities.errors';
import { WOMPI_CAPABILITIES_CLOCK } from './wompi-capabilities.types';
import type {
  AuthorizedLinkPaymentPolicy,
  SanitizedCapabilitiesReport,
  WompiCapabilitiesClock,
  WompiFormaPago,
  WompiInstallmentOption,
  WompiNormalizedCapabilities,
} from './wompi-capabilities.types';

const DEFAULT_CLOCK: WompiCapabilitiesClock = {
  now: () => Date.now(),
};

interface CachedCapabilitiesEntry {
  readonly configFingerprint: string;
  readonly capabilities: WompiNormalizedCapabilities;
}

/**
 * Servicio de capacidades del aplicativo Wompi (`GET /Aplicativo`) y política comercial
 * con comportamiento *fail-closed*:
 * - Verifica que el ambiente efectivo (`estaProductivo`) coincida con `WOMPI_ENV`.
 * - Aplica intersección estricta (habilitado en Wompi AND aprobado por Iris).
 * - Mantiene desactivados Puntos, Cuotas, QuickPay y Bitcoin por defecto salvo aprobación expresa.
 * - Impide crear enlaces sin al menos un método habilitado o con cuotas inválidas.
 * - Cachea sin secretos y se invalida automáticamente si cambian credenciales/configuración.
 */
@Injectable()
export class WompiCapabilitiesService {
  private readonly logger = new Logger(WompiCapabilitiesService.name);
  private readonly clock: WompiCapabilitiesClock;

  private cachedEntry: CachedCapabilitiesEntry | null = null;
  private inFlightFetch: Promise<WompiNormalizedCapabilities> | null = null;
  private cacheEpoch = 0;

  constructor(
    private readonly wompiConfig: WompiConfigService,
    private readonly wompiHttp: WompiHttpClient,
    @Optional()
    @Inject(WOMPI_CAPABILITIES_CLOCK)
    clock?: WompiCapabilitiesClock,
  ) {
    this.clock = clock ?? DEFAULT_CLOCK;
  }

  /**
   * Obtiene y valida las capacidades normalizadas desde caché vigente o consultando `GET /Aplicativo`.
   * Falla de forma segura (*fail-closed*) si Wompi está deshabilitado, inaccesible o inconsistente.
   */
  public async getCapabilities(options?: {
    forceRefresh?: boolean;
  }): Promise<WompiNormalizedCapabilities> {
    if (!this.wompiConfig.isEnabled()) {
      throw new WompiCapabilitiesError(
        WompiCapabilitiesErrorCode.WOMPI_CAPABILITIES_DISABLED,
        'La integración con Wompi está deshabilitada (WOMPI_ENABLED=false); no se puede asumir ambiente ni capacidades.',
      );
    }

    const fingerprint = this.wompiConfig.getCapabilitiesCacheFingerprint();
    const now = this.clock.now();

    if (this.cachedEntry) {
      if (this.cachedEntry.configFingerprint !== fingerprint) {
        this.clearCache();
      } else if (
        !options?.forceRefresh &&
        now < this.cachedEntry.capabilities.expiresAtMs
      ) {
        return this.cachedEntry.capabilities;
      }
    }

    if (!this.inFlightFetch) {
      const epochAtStart = this.cacheEpoch;
      this.inFlightFetch = this.fetchAndBuildCapabilities(
        fingerprint,
        epochAtStart,
      ).finally(() => {
        if (this.cacheEpoch === epochAtStart) {
          this.inFlightFetch = null;
        }
      });
    }

    return this.inFlightFetch;
  }

  /**
   * Guarda obligatoria antes de crear cualquier enlace de pago en Wompi.
   * Valida ambiente efectivo, al menos un método de pago y cuotas solicitadas si aplica.
   */
  public async assertReadyForLinkCreation(
    requestedInstallments?: number | null,
  ): Promise<AuthorizedLinkPaymentPolicy> {
    return this.resolveAuthorizedPaymentPolicy(requestedInstallments);
  }

  /**
   * Resuelve la política autorizada y la matriz exacta `formaPago` para crear enlaces.
   */
  public async resolveAuthorizedPaymentPolicy(
    requestedInstallments?: number | null,
  ): Promise<AuthorizedLinkPaymentPolicy> {
    const caps = await this.getCapabilities();

    if (
      requestedInstallments !== undefined &&
      requestedInstallments !== null
    ) {
      this.validateRequestedInstallments(caps, requestedInstallments);
    }

    return Object.freeze({
      merchant: caps.merchant,
      estaProductivo: caps.estaProductivo,
      formaPago: caps.formaPago,
      availableInstallments: caps.availableInstallments,
      maxAuthorizedInstallments: caps.maxAuthorizedInstallments,
    });
  }

  /**
   * Limpia la caché de capacidades en memoria.
   */
  public clearCache(): void {
    this.cacheEpoch += 1;
    this.cachedEntry = null;
    this.inFlightFetch = null;
  }

  /**
   * Genera un reporte diagnóstico sanitizado sin exponer secretos ni datos sensibles.
   */
  public async getSanitizedCapabilitiesReport(): Promise<SanitizedCapabilitiesReport> {
    const commercial = this.wompiConfig.getCommercialPaymentForms();
    const env = this.wompiConfig.getEnvironment();
    const payAtStoreEnabled = this.wompiConfig.isPayAtStoreEnabled();

    if (!this.wompiConfig.isEnabled()) {
      return Object.freeze({
        status: 'DISABLED',
        verifiedInLive: false,
        enabled: false,
        configuredEnvironment: env,
        payAtStoreEnabled,
        merchant: null,
        estaProductivo: null,
        formaPago: Object.freeze({
          permitirTarjetaCreditoDebido: commercial.allowCard,
          permitirPagoConPuntoAgricola: false,
          permitirPagoEnCuotasAgricola: false,
          permitirPagoEnBitcoin: false,
          permitePagoQuickPay: false,
        }),
        availableInstallments: Object.freeze([]),
        maxAuthorizedInstallments: this.wompiConfig.getMaxInstallments(),
        fetchedAt: null,
        expiresAt: null,
        message:
          'Wompi está deshabilitado (WOMPI_ENABLED=false); capacidades en vivo pendientes de credenciales reales.',
      });
    }

    try {
      const caps = await this.getCapabilities();
      return Object.freeze({
        status: 'VERIFIED',
        verifiedInLive: true,
        enabled: true,
        configuredEnvironment: env,
        payAtStoreEnabled,
        merchant: caps.merchant,
        estaProductivo: caps.estaProductivo,
        formaPago: caps.formaPago,
        availableInstallments: caps.availableInstallments,
        maxAuthorizedInstallments: caps.maxAuthorizedInstallments,
        fetchedAt: new Date(caps.fetchedAtMs).toISOString(),
        expiresAt: new Date(caps.expiresAtMs).toISOString(),
        message:
          'Capacidades verificadas contra GET /Aplicativo y alineadas con la política comercial de Iris.',
      });
    } catch (err) {
      const code =
        err instanceof WompiCapabilitiesError || err instanceof WompiApiError
          ? err.code
          : WompiCapabilitiesErrorCode.WOMPI_CAPABILITIES_UNAVAILABLE;
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudieron verificar las capacidades de Wompi.';

      return Object.freeze({
        status: 'UNAVAILABLE',
        verifiedInLive: false,
        enabled: true,
        configuredEnvironment: env,
        payAtStoreEnabled,
        merchant: null,
        estaProductivo: null,
        formaPago: null,
        availableInstallments: Object.freeze([]),
        maxAuthorizedInstallments: this.wompiConfig.getMaxInstallments(),
        fetchedAt: null,
        expiresAt: null,
        errorCode: code,
        message,
      });
    }
  }

  private async fetchAndBuildCapabilities(
    configFingerprint: string,
    epochAtStart: number,
  ): Promise<WompiNormalizedCapabilities> {
    let rawApp: WompiAplicativoResponse;
    try {
      rawApp = await this.wompiHttp.getAplicativo();
    } catch (err) {
      if (err instanceof WompiCapabilitiesError) {
        throw err;
      }
      const isRetryable = err instanceof WompiApiError ? err.retryable : true;
      const detail =
        err instanceof WompiApiError ? err.code : 'TRANSPORT_OR_GATEWAY_ERROR';
      throw new WompiCapabilitiesError(
        WompiCapabilitiesErrorCode.WOMPI_CAPABILITIES_UNAVAILABLE,
        `No fue posible consultar GET /Aplicativo en Wompi (${detail}); creación de enlaces bloqueada por fail-closed.`,
        isRetryable,
      );
    }

    const normalized = this.validateAndMapAplicativo(rawApp);

    if (epochAtStart === this.cacheEpoch) {
      this.cachedEntry = Object.freeze({
        configFingerprint,
        capabilities: normalized,
      });
    }

    this.logger.log(
      `Capacidades Wompi validadas para aplicativo=${normalized.merchant.idAplicativo} (estaProductivo=${normalized.estaProductivo}).`,
    );

    return normalized;
  }

  private validateAndMapAplicativo(
    app: WompiAplicativoResponse,
  ): WompiNormalizedCapabilities {
    // 1. Validar ambiente efectivo obligatorio (fail-closed)
    if (typeof app.estaProductivo !== 'boolean') {
      throw new WompiCapabilitiesError(
        WompiCapabilitiesErrorCode.WOMPI_CAPABILITIES_INVALID_ENVIRONMENT,
        'La respuesta de GET /Aplicativo no incluye un booleano válido en estaProductivo; se bloquea operación por seguridad.',
      );
    }

    const expectedProductive = this.wompiConfig.isProductionEnvironment();
    if (app.estaProductivo !== expectedProductive) {
      throw new WompiCapabilitiesError(
        WompiCapabilitiesErrorCode.WOMPI_ENVIRONMENT_MISMATCH,
        `Discrepancia de ambiente: GET /Aplicativo reporta estaProductivo=${app.estaProductivo}, pero Iris configuró WOMPI_ENV=${this.wompiConfig.getEnvironment()}.`,
      );
    }

    // 2. Validar coincidencia opcional con WOMPI_EXPECTED_APP_ID
    const expectedAppId = this.wompiConfig.getExpectedAppId();
    if (expectedAppId && app.idAplicativo !== expectedAppId) {
      throw new WompiCapabilitiesError(
        WompiCapabilitiesErrorCode.WOMPI_APP_ID_MISMATCH,
        `El idAplicativo reportado por Wompi (${app.idAplicativo}) no coincide con WOMPI_EXPECTED_APP_ID configurado.`,
      );
    }

    // 3. Extraer y validar cuotasDisponibles
    const availableInstallments: WompiInstallmentOption[] = (
      app.cuotasDisponibles || []
    )
      .filter(
        (c) =>
          typeof c.cantidadCuotas === 'number' &&
          Number.isInteger(c.cantidadCuotas) &&
          c.cantidadCuotas > 0 &&
          typeof c.tasa === 'number' &&
          Number.isFinite(c.tasa) &&
          c.tasa >= 0,
      )
      .map((c) =>
        Object.freeze({
          cantidadCuotas: c.cantidadCuotas,
          tasa: c.tasa,
        }),
      );

    const availableInstallmentTerms = Array.from(
      new Set(availableInstallments.map((c) => c.cantidadCuotas)),
    ).sort((a, b) => a - b);

    const commercial = this.wompiConfig.getCommercialPaymentForms();
    const maxConfiguredInstallments = this.wompiConfig.getMaxInstallments();

    if (commercial.allowCuotasAgricola) {
      if (availableInstallmentTerms.length === 0) {
        throw new WompiCapabilitiesError(
          WompiCapabilitiesErrorCode.WOMPI_INVALID_INSTALLMENTS_SELECTION,
          'WOMPI_ALLOW_CUOTAS_AGRICOLA=true, pero el aplicativo Wompi no tiene cuotasDisponibles habilitadas.',
        );
      }

      if (
        maxConfiguredInstallments !== null &&
        !availableInstallmentTerms.includes(maxConfiguredInstallments)
      ) {
        throw new WompiCapabilitiesError(
          WompiCapabilitiesErrorCode.WOMPI_INVALID_INSTALLMENTS_SELECTION,
          `WOMPI_MAX_INSTALLMENTS=${maxConfiguredInstallments} no está dentro de las cuotasDisponibles de Wompi (${availableInstallmentTerms.join(', ')}).`,
        );
      }
    }

    // 4. Intersección estricta (Wompi habilitado AND política comercial de Iris)
    const rawGatewayFlags = Object.freeze({
      aplicaPagoConPuntos: Boolean(app.aplicaPagoConPuntos),
      aplicaPagoConBitcoin: Boolean(app.aplicaPagoConBitcoin),
      aplicaPagoConQuickPay: Boolean(app.aplicaPagoConQuickPay),
    });

    const formaPago: WompiFormaPago = Object.freeze({
      permitirTarjetaCreditoDebido: commercial.allowCard,
      permitirPagoConPuntoAgricola:
        rawGatewayFlags.aplicaPagoConPuntos && commercial.allowPuntosAgricola,
      permitirPagoEnCuotasAgricola:
        availableInstallmentTerms.length > 0 && commercial.allowCuotasAgricola,
      permitirPagoEnBitcoin:
        rawGatewayFlags.aplicaPagoConBitcoin && commercial.allowBitcoin,
      permitePagoQuickPay:
        rawGatewayFlags.aplicaPagoConQuickPay && commercial.allowQuickpay,
    });

    // 5. Regla de no-vacío: al menos un método debe quedar habilitado
    const hasAtLeastOneMethod = Object.values(formaPago).some(Boolean);
    if (!hasAtLeastOneMethod) {
      throw new WompiCapabilitiesError(
        WompiCapabilitiesErrorCode.WOMPI_NO_PAYMENT_METHODS_ENABLED,
        'Ningún método de pago quedó habilitado tras aplicar la intersección entre Wompi y la política comercial de Iris.',
      );
    }

    const fetchedAtMs = this.clock.now();
    const ttlMs = this.wompiConfig.getCapabilitiesCacheTtlSeconds() * 1000;

    return Object.freeze({
      merchant: Object.freeze({
        idAplicativo: app.idAplicativo,
        nombre: app.nombre ?? null,
        numeroCuentaMasked: maskAccountNumber(app.numeroCuenta),
      }),
      estaProductivo: app.estaProductivo,
      rawGatewayFlags,
      availableInstallments: Object.freeze(availableInstallments),
      availableInstallmentTerms: Object.freeze(availableInstallmentTerms),
      maxAuthorizedInstallments: formaPago.permitirPagoEnCuotasAgricola
        ? maxConfiguredInstallments ??
          availableInstallmentTerms[availableInstallmentTerms.length - 1]
        : null,
      formaPago,
      fetchedAtMs,
      expiresAtMs: fetchedAtMs + ttlMs,
    });
  }

  private validateRequestedInstallments(
    caps: WompiNormalizedCapabilities,
    requestedInstallments: number,
  ): void {
    if (!caps.formaPago.permitirPagoEnCuotasAgricola) {
      throw new WompiCapabilitiesError(
        WompiCapabilitiesErrorCode.WOMPI_INVALID_INSTALLMENTS_SELECTION,
        'El pago en cuotas Banco Agrícola no está habilitado por la política comercial o por Wompi.',
      );
    }
    if (
      !Number.isInteger(requestedInstallments) ||
      !caps.availableInstallmentTerms.includes(requestedInstallments)
    ) {
      throw new WompiCapabilitiesError(
        WompiCapabilitiesErrorCode.WOMPI_INVALID_INSTALLMENTS_SELECTION,
        `El plazo de ${requestedInstallments} cuotas no está permitido; plazos válidos en Wompi: ${caps.availableInstallmentTerms.join(', ')}.`,
      );
    }
    if (
      caps.maxAuthorizedInstallments !== null &&
      requestedInstallments > caps.maxAuthorizedInstallments
    ) {
      throw new WompiCapabilitiesError(
        WompiCapabilitiesErrorCode.WOMPI_INVALID_INSTALLMENTS_SELECTION,
        `El plazo solicitado (${requestedInstallments} cuotas) supera el máximo autorizado por Iris (${caps.maxAuthorizedInstallments}).`,
      );
    }
  }
}

function maskAccountNumber(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length <= 4) {
    return '****';
  }
  return `****${trimmed.slice(-4)}`;
}
