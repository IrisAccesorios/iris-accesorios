import { Injectable } from '@nestjs/common';
import { WompiCapabilitiesService } from '../capabilities/wompi-capabilities.service';
import { WompiConfigService } from '../config/wompi-config.service';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import {
  WompiCreateLinkRequest,
  WompiFormaPagoRequest,
} from './wompi-external.dtos';
import { serializeWompiCreateLinkRequest } from './wompi-request-serializer';

export const WOMPI_MERCHANT_REFERENCE_MAX_LENGTH = 100;
export const WOMPI_PRODUCT_NAME_MAX_LENGTH = 150;

export interface BuildWompiCreateLinkInput {
  readonly order: {
    readonly id?: string;
    readonly orderNumber: string;
    readonly totalAmount: string | number;
    readonly totalCents?: number;
  };
  readonly payment: {
    readonly id?: string;
    readonly amount: string | number;
    readonly currency?: string | null;
  };
  readonly paymentAttempt: {
    readonly id?: string;
    readonly merchantReference: string;
    readonly expiresAt: Date;
  };
  readonly reservationExpiresAt?: Date | null;
  readonly requestedInstallments?: number | null;
  readonly now?: Date;
}

/**
 * Construye y valida el payload oficial `POST /EnlacePago` de Wompi El Salvador
 * a partir del estado persistido en servidor (`Order`, `Payment`, `PaymentAttempt`),
 * capacidades autorizadas (`WompiCapabilitiesService`) y URLs/tiempos de `WompiConfigService`.
 */
@Injectable()
export class WompiLinkBuilderService {
  constructor(
    private readonly wompiConfig: WompiConfigService,
    private readonly capabilitiesService: WompiCapabilitiesService,
  ) {}

  public async buildCreateLinkRequest(
    input: BuildWompiCreateLinkInput,
  ): Promise<WompiCreateLinkRequest> {
    const merchantReference = this.validateMerchantReference(
      input.paymentAttempt?.merchantReference,
    );

    const amountCents = this.resolveConsistentAmountCents(input);
    const montoDollars = Number((amountCents / 100).toFixed(2));

    const nombreProducto = this.buildSafeProductName(input.order?.orderNumber);

    const policy = await this.capabilitiesService.assertReadyForLinkCreation(
      input.requestedInstallments,
    );
    const formaPago = this.buildAndAssertFormaPago(policy.formaPago);

    const irisUrls = this.wompiConfig.getIrisUrls();
    const webhookUrl = irisUrls.webhookUrl?.trim() || '';
    const redirectUrl =
      irisUrls.redirectUrl?.trim() || irisUrls.returnUrl?.trim() || '';

    if (!webhookUrl) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_DISABLED,
        'WOMPI_WEBHOOK_URL es obligatoria en la configuración de servidor para crear enlaces de pago.',
        { retryable: false, ambiguous: false },
      );
    }
    if (!redirectUrl) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_DISABLED,
        'WOMPI_REDIRECT_URL o WOMPI_RETURN_URL es obligatoria en la configuración de servidor para crear enlaces de pago.',
        { retryable: false, ambiguous: false },
      );
    }

    const timings = this.wompiConfig.getTimings();
    const { fechaInicio, fechaFin } = this.resolveAlignedVigencia(
      input.paymentAttempt?.expiresAt,
      input.reservationExpiresAt,
      input.now,
    );

    const draft: WompiCreateLinkRequest = {
      identificadorEnlaceComercio: merchantReference,
      monto: montoDollars,
      nombreProducto,
      cantidad: 1,
      formaPago,
      configuracion: {
        urlRedirect: redirectUrl,
        urlWebhook: webhookUrl,
        esMontoEditable: false,
        esCantidadEditable: false,
        cantidadPorDefecto: 1,
        duracionInterfazIntentoMinutos: timings.reservationTtlMinutes,
        notificarTransaccionCliente: false,
      },
      vigencia: {
        fechaInicio,
        fechaFin,
      },
      limitesDeUso: {
        cantidadMaximaPagosExitosos: 1,
      },
    };

    return serializeWompiCreateLinkRequest(draft);
  }

  private validateMerchantReference(rawRef?: string | null): string {
    const trimmed = typeof rawRef === 'string' ? rawRef.trim() : '';
    if (!trimmed) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        'identificadorEnlaceComercio (merchantReference) es obligatorio.',
        { retryable: false, ambiguous: false },
      );
    }
    if (trimmed.length > WOMPI_MERCHANT_REFERENCE_MAX_LENGTH) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        `identificadorEnlaceComercio excede el límite máximo de ${WOMPI_MERCHANT_REFERENCE_MAX_LENGTH} caracteres.`,
        { retryable: false, ambiguous: false },
      );
    }
    return trimmed;
  }

  private resolveConsistentAmountCents(
    input: BuildWompiCreateLinkInput,
  ): number {
    const currency = (input.payment?.currency ?? 'USD').trim().toUpperCase();
    if (currency !== 'USD') {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        `Moneda no soportada para enlace Wompi: ${currency}. Se requiere USD.`,
        { retryable: false, ambiguous: false },
      );
    }

    const orderCents = this.toIntegerCents(
      input.order?.totalCents !== undefined
        ? input.order.totalCents / 100
        : input.order?.totalAmount,
      'Order.totalAmount',
    );
    const paymentCents = this.toIntegerCents(
      input.payment?.amount,
      'Payment.amount',
    );

    if (orderCents !== paymentCents) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        `Discrepancia monetaria entre Order (${orderCents} centavos) y Payment (${paymentCents} centavos).`,
        { retryable: false, ambiguous: false },
      );
    }

    if (orderCents < 1) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        'El monto mínimo permitido para enlaces Wompi es de $0.01 USD (1 centavo).',
        { retryable: false, ambiguous: false },
      );
    }

    return orderCents;
  }

  private toIntegerCents(rawAmount: unknown, label: string): number {
    const numeric = Number(rawAmount);
    if (!Number.isFinite(numeric) || numeric < 0) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        `El importe de ${label} es inválido.`,
        { retryable: false, ambiguous: false },
      );
    }
    return Math.round(numeric * 100);
  }

  private buildSafeProductName(rawOrderNumber?: string | null): string {
    const sanitizedOrderNumber =
      typeof rawOrderNumber === 'string'
        ? rawOrderNumber.replace(/[^A-Za-z0-9\-_]/g, '').trim()
        : '';
    const suffix = sanitizedOrderNumber || 'SIN-REFERENCIA';
    const full = `Compra Iris Accesorios - Orden ${suffix}`;
    return full.slice(0, WOMPI_PRODUCT_NAME_MAX_LENGTH);
  }

  private buildAndAssertFormaPago(
    formaPago: WompiFormaPagoRequest,
  ): WompiFormaPagoRequest {
    const normalized: WompiFormaPagoRequest = {
      permitirTarjetaCreditoDebido: Boolean(
        formaPago.permitirTarjetaCreditoDebido,
      ),
      permitirPagoConPuntoAgricola: Boolean(
        formaPago.permitirPagoConPuntoAgricola,
      ),
      permitirPagoEnCuotasAgricola: Boolean(
        formaPago.permitirPagoEnCuotasAgricola,
      ),
      permitirPagoEnBitcoin: Boolean(formaPago.permitirPagoEnBitcoin),
      permitePagoQuickPay: Boolean(formaPago.permitePagoQuickPay),
    };

    const hasAtLeastOneActive = Object.values(normalized).some(
      (enabled) => enabled === true,
    );
    if (!hasAtLeastOneActive) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        'Debe existir al menos un método activo en formaPago para construir el enlace Wompi.',
        { retryable: false, ambiguous: false },
      );
    }

    return normalized;
  }

  private resolveAlignedVigencia(
    attemptExpiresAt?: Date,
    reservationExpiresAt?: Date | null,
    now?: Date,
  ): { fechaInicio: string; fechaFin: string } {
    if (
      !(attemptExpiresAt instanceof Date) ||
      Number.isNaN(attemptExpiresAt.getTime())
    ) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        'PaymentAttempt.expiresAt debe ser una fecha UTC válida.',
        { retryable: false, ambiguous: false },
      );
    }

    if (reservationExpiresAt !== undefined && reservationExpiresAt !== null) {
      if (
        !(reservationExpiresAt instanceof Date) ||
        Number.isNaN(reservationExpiresAt.getTime())
      ) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_BAD_REQUEST,
          'reservationExpiresAt debe ser una fecha UTC válida.',
          { retryable: false, ambiguous: false },
        );
      }
      const driftMs = Math.abs(
        attemptExpiresAt.getTime() - reservationExpiresAt.getTime(),
      );
      if (driftMs > 1000) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_BAD_REQUEST,
          'vigencia.fechaFin del enlace Wompi debe coincidir exactamente con el vencimiento de las reservas de la orden.',
          { retryable: false, ambiguous: false },
        );
      }
    }

    const startUtc =
      now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
    if (attemptExpiresAt.getTime() <= startUtc.getTime()) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        'La vigencia del enlace Wompi (fechaFin) no puede estar vencida.',
        { retryable: false, ambiguous: false },
      );
    }

    return {
      fechaInicio: startUtc.toISOString(),
      fechaFin: attemptExpiresAt.toISOString(),
    };
  }
}
