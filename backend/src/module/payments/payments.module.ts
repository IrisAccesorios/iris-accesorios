import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { Payment } from './entities/payment.entity';
import { Order } from '../orders/entities/order.entity';
import { AuthModule } from '../auth/auth.module';
import {
  EcommercePaymentMethodPolicy,
  MockWompiProvider,
  WOMPI_PROVIDER,
  WompiConfigService,
} from './wompi';

@Module({
  imports: [TypeOrmModule.forFeature([Payment, Order]), AuthModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    WompiConfigService,
    EcommercePaymentMethodPolicy,
    MockWompiProvider,
    {
      provide: WOMPI_PROVIDER,
      useExisting: MockWompiProvider,
    },
  ],
  exports: [
    PaymentsService,
    WompiConfigService,
    EcommercePaymentMethodPolicy,
    WOMPI_PROVIDER,
  ],
})
export class PaymentsModule {}
