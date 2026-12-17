import {
  ConflictException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { PaymentAttemptRepository } from '../../repositories/payment-attempt.repository';
import { WompiConfigService } from '../config/wompi-config.service';
import { WompiLinkBuilderService } from '../contracts/wompi-link-builder.service';
import { validateWompiCreateLinkResponse } from '../contracts/wompi-response.validators';
import {
  sanitizePaymentAttemptFailureReason,
  validateWompiPaymentUrl,
} from '../domain/payment-attempt-state.policy';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { WompiHttpClient } from '../http/wompi-http.client';
import { sanitizeWompiLogString } from '../http/wompi-log-sanitizer.util';

export interface InitiateWompiLinkInput {
  readonly order: {
    readonly id: string;
    readonly orderNumber: string;
    readonly totalAmount: string | number;
    readonly totalCents?: number;
  };
  readonly payment: {
    readonly id: string;
    readonly amount: string | number;
    readonly currency?: string | null;
    readonly status: PaymentStatus;
  };
  readonly paymentAttemptId: string;
  readonly reservationExpiresAt?: Date | null;
  readonly requestedInstallments?: number | null;
  readonly onDefinitiveFailure?: (orderId: string) => Promise<void>;
}

export interface InitiateWompiLinkResult {
  readonly paymentAttemptId: string;
  readonly paymentAttemptStatus: PaymentAttemptStatus;
  readonly merchantReference: string;
  readonly externalLinkId: string | null;
  readonly paymentUrl: string | null;
  readonly paymentLinkExpiresAt: string | null;
  readonly pendingExternalSync: boolean;
  readonly definitiveFailure: boolean;
}

/**
 * Orquestador de invocación externa `POST /EnlacePago` y persistencia atómica
 * del intento de pago (`PaymentAttempt`).
 *
 * Garantías de BE-WOMPI-18:
 * - Se ejecuta estrictamente fuera de la transacción de creación del pedido.
 * - Rechaza si el pago ya tiene un enlace ACTIVE cobrable o si el intento no está en CREATING.
 * - Valida `idEnlace`, `urlEnlace` (HTTPS + host oficial Wompi) y `estaProductivo` vs ambiente.
 * - Persiste ACTIVE en transacción corta; ante timeout/5xx/ambigüedad marca UNKNOWN sin
 *   emitir segundo POST de sustitución; ante 4xx definitivo marca FAILED sanitizado.
 */
@Injectable()
export class WompiLinkInitiationService {
  private readonly logger = new Logger(WompiLinkInitiationService.name);

  constructor(
    private readonly paymentAttemptRepository: PaymentAttemptRepository,
    private readonly linkBuilder: WompiLinkBuilderService,
    private readonly wompiHttp: WompiHttpClient,
    private readonly wompiConfig: WompiConfigService,
    @Optional()
    private readonly extraSanitizer?: unknown,
  ) {}

  public async initiateLinkForAttempt(
    input: InitiateWompiLinkInput,
  ): Promise<InitiateWompiLinkResult> {
    const existingChargeable =
      await this.paymentAttemptRepository.findActiveChargeableByPaymentId(
        input.payment.id,
      );

    if (existingChargeable?.status === PaymentAttemptStatus.ACTIVE) {
      throw new ConflictException({
        success: false,
        code: 'PAYMENT_ALREADY_HAS_ACTIVE_LINK',
        message: 'El pago ya cuenta con un enlace activo cobrable.',
      });
    }

    if (
      !existingChargeable ||
      existingChargeable.id !== input.paymentAttemptId ||
      existingChargeable.status !== PaymentAttemptStatus.CREATING
    ) {
      throw new ConflictException({
        success: false,
        code: 'PAYMENT_ATTEMPT_NOT_CREATING',
        message:
          'El intento de pago no se encuentra en estado CREATING para iniciar un enlace.',
      });
    }

    const requestPayload = await this.linkBuilder.buildCreateLinkRequest({
      order: input.order,
      payment: input.payment,
      paymentAttempt: {
        id: existingChargeable.id,
        merchantReference: existingChargeable.merchantReference,
        expiresAt: existingChargeable.expiresAt,
      },
      reservationExpiresAt: input.reservationExpiresAt,
      requestedInstallments: input.requestedInstallments,
    });

    try {
      const rawResponse = await this.wompiHttp.createEnlacePago(requestPayload);
      const validated = validateWompiCreateLinkResponse(rawResponse);

      const expectedProd = this.wompiConfig.getExpectedEstaProductivo();
      if (validated.estaProductivo !== expectedProd) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
          `Aislamiento de ambiente violado: Wompi devolvió estaProductivo=${String(validated.estaProductivo)} cuando el ambiente configurado es production=${String(expectedProd)}.`,
          { retryable: false, ambiguous: true },
        );
      }

      const validatedUrl = validateWompiPaymentUrl(validated.urlEnlace);
      const externalLinkId = String(validated.idEnlace);

      const updatedAttempt =
        await this.paymentAttemptRepository.transitionStatus(
          existingChargeable.id,
          {
            toStatus: PaymentAttemptStatus.ACTIVE,
            externalLinkId,
            paymentUrl: validatedUrl,
            expiresAt: existingChargeable.expiresAt,
            expectedEnvironment: existingChargeable.environment,
          },
        );

      return {
        paymentAttemptId: updatedAttempt.id,
        paymentAttemptStatus: updatedAttempt.status,
        merchantReference: updatedAttempt.merchantReference,
        externalLinkId: updatedAttempt.externalLinkId ?? externalLinkId,
        paymentUrl: updatedAttempt.paymentUrl ?? validatedUrl,
        paymentLinkExpiresAt: updatedAttempt.expiresAt.toISOString(),
        pendingExternalSync: false,
        definitiveFailure: false,
      };
    } catch (error: any) {
      if (this.isDefinitiveClientRejection(error)) {
        const sanitizedReason = sanitizePaymentAttemptFailureReason(
          sanitizeWompiLogString(
            error?.message || 'Rechazo definitivo 4xx en Wompi',
          ),
        );

        const failedAttempt =
          await this.paymentAttemptRepository.transitionStatus(
            existingChargeable.id,
            {
              toStatus: PaymentAttemptStatus.FAILED,
              failureReason: sanitizedReason,
              expectedEnvironment: existingChargeable.environment,
            },
          );

        if (
          input.payment.status === PaymentStatus.PENDING &&
          input.onDefinitiveFailure
        ) {
          await input.onDefinitiveFailure(input.order.id);
        }

        return {
          paymentAttemptId: failedAttempt.id,
          paymentAttemptStatus: failedAttempt.status,
          merchantReference: failedAttempt.merchantReference,
          externalLinkId: null,
          paymentUrl: null,
          paymentLinkExpiresAt: null,
          pendingExternalSync: false,
          definitiveFailure: true,
        };
      }

      if (this.isAmbiguousOrTransientFailure(error)) {
        const sanitizedReason = sanitizePaymentAttemptFailureReason(
          sanitizeWompiLogString(
            error?.message || 'Resultado ambiguo al crear enlace en Wompi',
          ),
        );

        this.logger.warn(
          `[BE-WOMPI-18] Resultado ambiguo en POST /EnlacePago para ref=${existingChargeable.merchantReference}; marcando intento como UNKNOWN para conciliación (BE-WOMPI-27). Motivo: ${sanitizedReason}`,
        );

        const unknownAttempt =
          await this.paymentAttemptRepository.transitionStatus(
            existingChargeable.id,
            {
              toStatus: PaymentAttemptStatus.UNKNOWN,
              failureReason: sanitizedReason,
              nextReconcileAt: new Date(Date.now() + 60_000),
              expectedEnvironment: existingChargeable.environment,
            },
          );

        return {
          paymentAttemptId: unknownAttempt.id,
          paymentAttemptStatus: unknownAttempt.status,
          merchantReference: unknownAttempt.merchantReference,
          externalLinkId: null,
          paymentUrl: null,
          paymentLinkExpiresAt: null,
          pendingExternalSync: true,
          definitiveFailure: false,
        };
      }

      throw error;
    }
  }

  private isDefinitiveClientRejection(error: unknown): boolean {
    if (error instanceof WompiApiError) {
      if (error.ambiguous) {
        return false;
      }
      if (
        error.httpStatus !== undefined &&
        error.httpStatus >= 400 &&
        error.httpStatus < 500 &&
        error.httpStatus !== 408 &&
        error.httpStatus !== 429
      ) {
        return true;
      }
      return (
        error.code === WompiApiErrorCode.WOMPI_BAD_REQUEST ||
        error.code === WompiApiErrorCode.WOMPI_FORBIDDEN ||
        error.code === WompiApiErrorCode.WOMPI_NOT_FOUND
      );
    }
    return false;
  }

  private isAmbiguousOrTransientFailure(error: unknown): boolean {
    if (error instanceof WompiApiError) {
      if (error.ambiguous) {
        return true;
      }
      return (
        error.code === WompiApiErrorCode.WOMPI_TIMEOUT ||
        error.code === WompiApiErrorCode.WOMPI_TRANSPORT_ERROR ||
        error.code === WompiApiErrorCode.WOMPI_SERVER_ERROR ||
        error.code === WompiApiErrorCode.WOMPI_INVALID_RESPONSE ||
        error.code === WompiApiErrorCode.WOMPI_RESPONSE_TOO_LARGE ||
        error.code === WompiApiErrorCode.WOMPI_HOST_NOT_ALLOWED ||
        error.code === WompiApiErrorCode.WOMPI_RATE_LIMITED
      );
    }
    return false;
  }
}
