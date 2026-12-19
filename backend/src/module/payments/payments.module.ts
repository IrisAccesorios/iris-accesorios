import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { Payment } from './entities/payment.entity';
import { PaymentAttempt } from './entities/payment-attempt.entity';
import { PaymentReceipt } from './entities/payment-receipt.entity';
import { PaymentWebhookEvent } from './entities/payment-webhook-event.entity';
import { PaymentAttemptRepository } from './repositories/payment-attempt.repository';
import { PaymentReceiptRepository } from './repositories/payment-receipt.repository';
import { PaymentWebhookEventRepository } from './repositories/payment-webhook-event.repository';
import { Order } from '../orders/entities/order.entity';
import { AuthModule } from '../auth/auth.module';
import {
  EcommercePaymentMethodPolicy,
  MockWompiProvider,
  WOMPI_PROVIDER,
  WompiAuthService,
  WompiCapabilitiesService,
  WompiConfigService,
  WompiHttpClient,
  WompiLinkBuilderService,
  WompiLinkInitiationService,
  WompiObservabilityService,
  WompiOrderReceiptService,
  WompiPaymentStateMachineService,
  WompiReceiptRetrievalService,
  WompiReceiptStorageService,
  WompiReceiptWorkerService,
  WompiStatusController,
  WompiStatusService,
  WompiTransactionVerificationService,
  WompiWebhookController,
  WompiWebhookProcessorService,
  WompiWebhookSignatureService,
  HttpWompiProvider,
} from './wompi';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Payment,
      PaymentAttempt,
      PaymentReceipt,
      PaymentWebhookEvent,
      Order,
    ]),
    AuthModule,
  ],
  controllers: [
    PaymentsController,
    WompiWebhookController,
    WompiStatusController,
  ],
  providers: [
    PaymentsService,
    PaymentAttemptRepository,
    PaymentReceiptRepository,
    PaymentWebhookEventRepository,
    WompiConfigService,
    WompiAuthService,
    WompiHttpClient,
    WompiCapabilitiesService,
    WompiLinkBuilderService,
    WompiLinkInitiationService,
    WompiTransactionVerificationService,
    HttpWompiProvider,
    EcommercePaymentMethodPolicy,
    WompiObservabilityService,
    WompiOrderReceiptService,
    WompiPaymentStateMachineService,
    WompiWebhookSignatureService,
    WompiWebhookProcessorService,
    WompiStatusService,
    WompiReceiptRetrievalService,
    WompiReceiptStorageService,
    WompiReceiptWorkerService,
    WompiOrderReceiptService,
    WompiObservabilityService,
    MockWompiProvider,
    {
      provide: WOMPI_PROVIDER,
      useExisting: MockWompiProvider,
    },
  ],
  exports: [
    PaymentsService,
    PaymentAttemptRepository,
    PaymentReceiptRepository,
    PaymentWebhookEventRepository,
    WompiConfigService,
    WompiAuthService,
    WompiHttpClient,
    WompiCapabilitiesService,
    WompiLinkBuilderService,
    WompiLinkInitiationService,
    WompiTransactionVerificationService,
    HttpWompiProvider,
    EcommercePaymentMethodPolicy,
    WompiObservabilityService,
    WompiOrderReceiptService,
    WompiPaymentStateMachineService,
    WompiWebhookSignatureService,
    WompiWebhookProcessorService,
    WompiStatusService,
    WompiReceiptRetrievalService,
    WompiReceiptStorageService,
    WompiReceiptWorkerService,
    WompiOrderReceiptService,
    WompiObservabilityService,
    WOMPI_PROVIDER,
  ],
})
export class PaymentsModule {}
