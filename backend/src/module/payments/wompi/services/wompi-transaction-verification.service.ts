import { Injectable, Optional } from '@nestjs/common';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentAttemptRepository } from '../../repositories/payment-attempt.repository';
import { WompiConfigService } from '../config/wompi-config.service';
import {
  WompiDomainErrorCode,
  WompiDomainException,
} from '../domain/wompi-domain-errors';
import {
  PaymentTransitionOrigin,
  VerifiedWompiPaymentEvidence,
} from '../domain/wompi-domain.contracts';
import { WompiHttpClient } from '../http/wompi-http.client';
import { WompiObservabilityService } from '../observability/wompi-observability.service';
import { WompiTransactionStatus } from '../types/wompi.types';

export interface VerifyWompiTransactionInput {
  readonly transactionId: string;
  readonly source:
    | PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API
    | PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API;
  readonly order: {
    readonly id: string;
    readonly totalAmount: string | number;
    readonly totalCents?: number;
  };
  readonly payment: {
    readonly id: string;
    readonly amount: string | number;
    readonly currency?: string | null;
  };
  readonly paymentAttempt: {
    readonly id: string;
    readonly externalLinkId?: string | null;
    readonly merchantReference: string;
  };
}

export interface VerifyWompiTransactionResult {
  readonly approved: boolean;
  readonly status: WompiTransactionStatus;
  readonly transactionId: string;
  readonly authorizationCode: string | null;
  readonly issuedAt: Date;
  readonly verifiedAmountCents: number;
  readonly currency: 'USD';
  readonly isProduction: boolean;
  readonly externalLinkId: string | null;
  readonly merchantReference: string;
  readonly failureReason: string | null;
  readonly evidence?: VerifiedWompiPaymentEvidence;
}

/**
 * Verificador autoritativo de transacciones bancarias contra Wompi SV (`BE-WOMPI-24`).
 * Nunca confía en un HTTP 200 ni en datos sin verificar: valida aprobación real
 * (`ExitosaAprobada` + `esAprobada`), monto exacto en centavos, ambiente (`esReal`),
 * aplicativo (`expectedAppId`), correlación con `idEnlace`/`merchantReference` y
 * unicidad de `transactionId`.
 */
@Injectable()
export class WompiTransactionVerificationService {
  constructor(
    private readonly wompiHttp: WompiHttpClient,
    private readonly wompiConfig: WompiConfigService,
    private readonly paymentAttemptRepository: PaymentAttemptRepository,
    @Optional()
    private readonly observability?: WompiObservabilityService,
  ) {}

  public async verifyTransaction(
    input: VerifyWompiTransactionInput,
  ): Promise<VerifyWompiTransactionResult> {
    const cleanTxId =
      typeof input.transactionId === 'string' ? input.transactionId.trim() : '';
    if (!cleanTxId) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        'transactionId es obligatorio para verificación bancaria.',
      );
    }

    // 1. Unicidad de transactionId antes de cualquier finalización
    const existingWithTx =
      await this.paymentAttemptRepository.findByTransactionId(
        PaymentProvider.WOMPI,
        cleanTxId,
      );
    if (existingWithTx && existingWithTx.id !== input.paymentAttempt.id) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INCIDENT_CONFLICT,
        `La transacción ${cleanTxId} ya está asociada a otro intento de pago.`,
      );
    }

    // 2. Consulta autoritativa GET /TransaccionCompra/{id}
    const tx = await this.wompiHttp.getTransaccionCompra(cleanTxId);

    // 3. Verificación estricta de ambiente (esReal vs WompiConfigService)
    const expectedProd = this.wompiConfig.getExpectedEstaProductivo();
    if (tx.esReal !== expectedProd) {
      this.observability?.recordDiscrepancyAlert('ENVIRONMENT', {
        orderId: input.order.id,
        paymentAttemptId: input.paymentAttempt.id,
        merchantReference: input.paymentAttempt.merchantReference,
        transactionId: cleanTxId,
      });
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        `Ambiente incompatible en transacción Wompi: esReal=${String(tx.esReal)} vs expected=${String(expectedProd)}.`,
      );
    }

    // 4. Verificación estricta de pertenencia al aplicativo de Iris
    const expectedAppId = this.wompiConfig.getExpectedAppId();
    if (expectedAppId) {
      const actualAppId = tx.idAplicativo?.trim() || '';
      if (!actualAppId || actualAppId !== expectedAppId) {
        throw new WompiDomainException(
          WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
          'La transacción Wompi no pertenece al aplicativo comercial de Iris.',
        );
      }
    }

    // 5. Correlación con idEnlace y referencia comercial (consultando GET /EnlacePago/{id} si falta referencia)
    let resolvedLinkId =
      tx.idEnlace !== undefined && tx.idEnlace !== null
        ? String(tx.idEnlace).trim()
        : null;
    let resolvedMerchantRef = tx.identificadorEnlaceComercio?.trim() || null;

    if (
      !resolvedMerchantRef &&
      (resolvedLinkId || input.paymentAttempt.externalLinkId)
    ) {
      const lookupLinkId =
        resolvedLinkId || String(input.paymentAttempt.externalLinkId);
      const linkDetails = await this.wompiHttp.getEnlacePago(lookupLinkId);
      resolvedLinkId = String(linkDetails.idEnlace);
      resolvedMerchantRef =
        linkDetails.identificadorEnlaceComercio?.trim() || null;
    }

    if (
      input.paymentAttempt.externalLinkId &&
      resolvedLinkId &&
      resolvedLinkId !== input.paymentAttempt.externalLinkId.trim()
    ) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        'El idEnlace de la transacción no coincide con el PaymentAttempt.',
      );
    }

    if (
      !resolvedMerchantRef ||
      resolvedMerchantRef !== input.paymentAttempt.merchantReference.trim()
    ) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        'La referencia comercial de la transacción no coincide con el intento de pago.',
      );
    }

    // 6. Comparación exacta en centavos (rechaza incluso 0.01 USD de diferencia)
    const txCents = Math.round(Number(tx.monto) * 100);
    const orderCents =
      input.order.totalCents !== undefined
        ? input.order.totalCents
        : Math.round(Number(input.order.totalAmount) * 100);
    const paymentCents = Math.round(Number(input.payment.amount) * 100);

    if (
      !Number.isInteger(txCents) ||
      txCents < 1 ||
      txCents !== orderCents ||
      txCents !== paymentCents
    ) {
      this.observability?.recordDiscrepancyAlert('AMOUNT', {
        orderId: input.order.id,
        paymentAttemptId: input.paymentAttempt.id,
        merchantReference: input.paymentAttempt.merchantReference,
        transactionId: cleanTxId,
        txCents,
        orderCents,
      });
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_INVARIANT_VIOLATION,
        `Discrepancia exacta de monto: Wompi=${txCents}c, Order=${orderCents}c, Payment=${paymentCents}c.`,
      );
    }

    // 7. Nunca tratar HTTP 200 como éxito: validar resultadoTransaccion y esAprobada
    const normalizedOutcome = tx.resultadoTransaccion.trim();
    const isApproved =
      tx.esAprobada === true &&
      normalizedOutcome.toLowerCase() === 'exitosaaprobada';

    const authorizationCode = tx.codigoAutorizacion?.trim() || null;
    const issuedAt = new Date(tx.fechaTransaccion);

    if (!isApproved) {
      const lower = normalizedOutcome.toLowerCase();
      const status: WompiTransactionStatus =
        lower.includes('declin') || lower.includes('rechaz')
          ? 'DECLINED'
          : lower.includes('anul') || lower.includes('void')
            ? 'VOIDED'
            : lower.includes('fall') || lower.includes('error')
              ? 'ERROR'
              : 'PENDING';

      return {
        approved: false,
        status,
        transactionId: tx.idTransaccion,
        authorizationCode,
        issuedAt,
        verifiedAmountCents: txCents,
        currency: 'USD',
        isProduction: tx.esReal,
        externalLinkId: resolvedLinkId,
        merchantReference: resolvedMerchantRef,
        failureReason: tx.mensajeError?.trim() || normalizedOutcome,
      };
    }

    if (!authorizationCode) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        'La transacción aprobada en Wompi carece de código de autorización.',
      );
    }

    const evidence: VerifiedWompiPaymentEvidence = {
      source: input.source,
      provider: PaymentProvider.WOMPI,
      transactionId: tx.idTransaccion,
      authorizationCode,
      verifiedAmountCents: txCents,
      currency: 'USD',
      isProduction: tx.esReal,
      externalLinkId: resolvedLinkId,
      merchantReference: resolvedMerchantRef,
      verifiedAt: issuedAt,
    };

    return {
      approved: true,
      status: 'APPROVED',
      transactionId: tx.idTransaccion,
      authorizationCode,
      issuedAt,
      verifiedAmountCents: txCents,
      currency: 'USD',
      isProduction: tx.esReal,
      externalLinkId: resolvedLinkId,
      merchantReference: resolvedMerchantRef,
      failureReason: null,
      evidence,
    };
  }
}
