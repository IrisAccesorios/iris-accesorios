import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { Payment } from './entities/payment.entity';
import { PaymentAttempt } from './entities/payment-attempt.entity';
import { PaymentReceipt } from './entities/payment-receipt.entity';
import { PaymentAttemptRepository } from './repositories/payment-attempt.repository';
import { PaymentReceiptRepository } from './repositories/payment-receipt.repository';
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
} from './wompi';

@Module({
  imports: [
    TypeOrmModule.forFeature([Payment, PaymentAttempt, PaymentReceipt, Order]),
    AuthModule,
  ],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    PaymentAttemptRepository,
    PaymentReceiptRepository,
    WompiConfigService,
    WompiAuthService,
    WompiHttpClient,
    WompiCapabilitiesService,
    EcommercePaymentMethodPolicy,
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
    WompiConfigService,
    WompiAuthService,
    WompiHttpClient,
    WompiCapabilitiesService,
    EcommercePaymentMethodPolicy,
    WOMPI_PROVIDER,
  ],
})
export class PaymentsModule {}
