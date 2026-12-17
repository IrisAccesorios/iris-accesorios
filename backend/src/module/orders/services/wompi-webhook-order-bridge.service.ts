import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PaymentWebhookEvent } from '../../payments/entities/payment-webhook-event.entity';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentProvider } from '../../payments/enums/payment-provider.enum';
import { PaymentAttemptRepository } from '../../payments/repositories/payment-attempt.repository';
import { WebhookCorrelationLinks } from '../../payments/repositories/payment-webhook-event.repository';
import { PaymentTransitionOrigin } from '../../payments/wompi/domain/wompi-domain.contracts';
import { WompiPaymentFinalizationService } from '../../payments/wompi/services/wompi-payment-finalization.service';
import { WompiTransactionVerificationService } from '../../payments/wompi/services/wompi-transaction-verification.service';
import {
  WompiWebhookEventHandler,
  WompiWebhookProcessorService,
} from '../../payments/wompi/webhook/wompi-webhook-processor.service';
import { Order } from '../entities/order.entity';

/**
 * Puente entre el worker durable de webhooks (`PaymentsModule`) y el finalizador
 * atómico de órdenes/pagos (`OrdersModule`) sin crear dependencias circulares.
 */
@Injectable()
export class WompiWebhookOrderBridgeService
  implements OnModuleInit, WompiWebhookEventHandler
{
  private readonly logger = new Logger(WompiWebhookOrderBridgeService.name);

  constructor(
    private readonly webhookProcessor: WompiWebhookProcessorService,
    private readonly paymentAttemptRepository: PaymentAttemptRepository,
    private readonly verificationService: WompiTransactionVerificationService,
    private readonly finalizationService: WompiPaymentFinalizationService,
    private readonly dataSource: DataSource,
  ) {}

  onModuleInit(): void {
    this.webhookProcessor.setEventHandler(this);
  }

  async handleEvent(
    event: PaymentWebhookEvent,
  ): Promise<WebhookCorrelationLinks | void> {
    const attempt =
      (event.merchantReference
        ? await this.paymentAttemptRepository.findByMerchantReference(
            event.merchantReference,
          )
        : null) ??
      (event.externalLinkId
        ? await this.paymentAttemptRepository.findByExternalLinkId(
            PaymentProvider.WOMPI,
            event.externalLinkId,
          )
        : null);

    if (!attempt) {
      this.logger.warn(
        `[BE-WOMPI-23] Webhook sin PaymentAttempt correlacionable (ref=${event.merchantReference ?? 'N/A'}, link=${event.externalLinkId ?? 'N/A'}).`,
      );
      return;
    }

    const payment = await this.dataSource.getRepository(Payment).findOne({
      where: { id: attempt.paymentId },
    });
    if (!payment) {
      return { paymentAttemptId: attempt.id };
    }

    const order = await this.dataSource.getRepository(Order).findOne({
      where: { id: payment.orderId },
    });
    if (!order) {
      return { paymentId: payment.id, paymentAttemptId: attempt.id };
    }

    const txId = event.transactionId?.trim();
    if (!txId) {
      return {
        orderId: order.id,
        paymentId: payment.id,
        paymentAttemptId: attempt.id,
      };
    }

    const verification = await this.verificationService.verifyTransaction({
      transactionId: txId,
      source: PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
      order: {
        id: order.id,
        totalAmount: order.totalAmount,
      },
      payment: {
        id: payment.id,
        amount: payment.amount,
        currency: 'USD',
      },
      paymentAttempt: {
        id: attempt.id,
        externalLinkId: attempt.externalLinkId,
        merchantReference: attempt.merchantReference,
      },
    });

    if (verification.approved && verification.evidence) {
      await this.finalizationService.finalizeVerifiedPayment({
        orderId: order.id,
        paymentId: payment.id,
        paymentAttemptId: attempt.id,
        evidence: verification.evidence,
        correlationId: event.correlationId ?? undefined,
      });
    }

    return {
      orderId: order.id,
      paymentId: payment.id,
      paymentAttemptId: attempt.id,
    };
  }
}
