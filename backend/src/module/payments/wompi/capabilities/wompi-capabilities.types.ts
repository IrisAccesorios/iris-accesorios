export const WOMPI_CAPABILITIES_CLOCK = 'WOMPI_CAPABILITIES_CLOCK';

export interface WompiCapabilitiesClock {
  now(): number;
}

/**
 * Matriz exacta de 5 booleanos `formaPago` exigida por `POST /EnlacePago` de Wompi SV.
 * Respetar ortografía oficial de Wompi (`Debido`, `permite`).
 */
export interface WompiFormaPago {
  readonly permitirTarjetaCreditoDebido: boolean;
  readonly permitirPagoConPuntoAgricola: boolean;
  readonly permitirPagoEnCuotasAgricola: boolean;
  readonly permitirPagoEnBitcoin: boolean;
  readonly permitePagoQuickPay: boolean;
}

export interface WompiMerchantSummary {
  readonly idAplicativo: string;
  readonly nombre: string | null;
  readonly numeroCuentaMasked: string | null;
}

export interface WompiInstallmentOption {
  readonly cantidadCuotas: number;
  readonly tasa: number;
}

export interface WompiGatewayRawFlags {
  readonly aplicaPagoConPuntos: boolean;
  readonly aplicaPagoConBitcoin: boolean;
  readonly aplicaPagoConQuickPay: boolean;
}

export interface WompiNormalizedCapabilities {
  readonly merchant: WompiMerchantSummary;
  readonly estaProductivo: boolean;
  readonly rawGatewayFlags: WompiGatewayRawFlags;
  readonly availableInstallments: readonly WompiInstallmentOption[];
  readonly availableInstallmentTerms: readonly number[];
  readonly maxAuthorizedInstallments: number | null;
  readonly formaPago: WompiFormaPago;
  readonly fetchedAtMs: number;
  readonly expiresAtMs: number;
}

export interface AuthorizedLinkPaymentPolicy {
  readonly merchant: WompiMerchantSummary;
  readonly estaProductivo: boolean;
  readonly formaPago: WompiFormaPago;
  readonly availableInstallments: readonly WompiInstallmentOption[];
  readonly maxAuthorizedInstallments: number | null;
}

export interface SanitizedCapabilitiesReport {
  readonly status: 'DISABLED' | 'VERIFIED' | 'UNAVAILABLE';
  readonly verifiedInLive: boolean;
  readonly enabled: boolean;
  readonly configuredEnvironment: 'test' | 'production';
  readonly payAtStoreEnabled: boolean;
  readonly merchant: WompiMerchantSummary | null;
  readonly estaProductivo: boolean | null;
  readonly formaPago: WompiFormaPago | null;
  readonly availableInstallments: readonly WompiInstallmentOption[];
  readonly maxAuthorizedInstallments: number | null;
  readonly fetchedAt: string | null;
  readonly expiresAt: string | null;
  readonly errorCode?: string;
  readonly message: string;
}
