import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersController } from './orders.controller';
import { EcommerceCheckoutController } from './ecommerce-checkout.controller';
import { AdminOrdersController } from './admin-orders.controller';
import { CustomerOrdersController } from './controllers/customer-orders.controller';

import { OrdersService } from './orders.service';
import { CustomerOrdersService } from './services/customer-orders.service';
import { OrderEventsPublisherService } from './services/order-events-publisher.service';
import { OrderStatusNotificationListener } from './listeners/order-status-notification.listener';
import { OrderStatusMailService } from './services/order-status-mail.service';
import { OrderOutboxService } from './services/order-outbox.service';

import { Order } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { OrderDelivery } from './entities/order-delivery.entity';
import { GuestCustomer } from './entities/guest-customer.entity';
import { OrderStatusHistory } from './entities/order-status-history.entity';
import { Customer } from '../customers/entities/customer.entity';
import { CustomerAddress } from '../customers/entities/customer-address.entity';
import { CustomersModule } from '../customers/customers.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { Branch } from '../branches/entities/branch.entity';
import { Product } from '../products/entities/product.entity';
import { CheckoutIdempotency } from './entities/checkout-idempotency.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { InventoryReservation } from '../inventory/entities/inventory-reservation.entity';
import { InventoryMovement } from '../inventory/entities/inventory-movement.entity';
import { ProductVariantConfig } from '../products/entities/product-variant-config.entity';
import { OrderOutbox } from './entities/order-outbox.entity';
import { Sale } from '../sales/entities/sale.entity';
import { SaleDetail } from '../sales/entities/sale-detail.entity';

import { User } from '../users/entities/user.entity';

import { InventoryModule } from '../inventory/inventory.module';
import { LegalModule } from '../legal/legal.module';
import { PaymentsModule } from '../payments/payments.module';

import { OrderStatusAuthGuard } from './guards/order-status-auth.guard';
import { OrderStateMachineService } from './services/order-state-machine.service';
import { OrderCancellationCoordinatorService } from './services/order-cancellation-coordinator.service';
import { OrderStatusHistorySubscriber } from './subscribers/order-status-history.subscriber';
import { OrderPricingService } from './services/order-pricing.service';
import { OrderInventoryCoordinatorService } from './services/order-inventory-coordinator.service';
import { OrderStateTransitionService } from './services/order-state-transition.service';
import { WompiWebhookOrderBridgeService } from './services/wompi-webhook-order-bridge.service';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import {
  PAYMENT_FINALIZATION_PORT,
  WompiLinkExpirationService,
  WompiPaymentFinalizationService,
  WompiReconciliationSchedulerService,
  WompiRetryController,
  WompiRetryService,
} from '../payments/wompi';

@Module({
  imports: [
    forwardRef(() => CustomersModule),
    forwardRef(() => InventoryModule),
    NotificationsModule,
    LegalModule,
    PaymentsModule,
    TypeOrmModule.forFeature([
      Order,
      OrderItem,
      OrderDelivery,
      GuestCustomer,
      OrderStatusHistory,
      Customer,
      CustomerAddress,
      Branch,
      Product,
      CheckoutIdempotency,
      Inventory,
      InventoryReservation,
      InventoryMovement,
      ProductVariantConfig,
      OrderOutbox,
      User,
      InventoryDetail,
      Sale,
      SaleDetail,
    ]),
  ],
  controllers: [
    OrdersController,
    EcommerceCheckoutController,
    AdminOrdersController,
    CustomerOrdersController,
    WompiRetryController,
  ],
  providers: [
    OrdersService,
    CustomerOrdersService,
    OrderEventsPublisherService,
    OrderStatusNotificationListener,
    OrderStatusMailService,
    OrderStatusAuthGuard,
    OrderStateMachineService,
    OrderCancellationCoordinatorService,
    OrderStatusHistorySubscriber,
    OrderOutboxService,
    OrderPricingService,
    OrderInventoryCoordinatorService,
    OrderStateTransitionService,
    WompiPaymentFinalizationService,
    WompiReconciliationSchedulerService,
    WompiLinkExpirationService,
    WompiRetryService,
    WompiWebhookOrderBridgeService,
    {
      provide: PAYMENT_FINALIZATION_PORT,
      useExisting: WompiPaymentFinalizationService,
    },
  ],
  exports: [
    OrdersService,
    CustomerOrdersService,
    OrderEventsPublisherService,
    OrderStatusNotificationListener,
    OrderStatusMailService,
    OrderStatusAuthGuard,
    OrderStateMachineService,
    OrderCancellationCoordinatorService,
    OrderStatusHistorySubscriber,
    OrderOutboxService,
    OrderPricingService,
    OrderInventoryCoordinatorService,
    OrderStateTransitionService,
    WompiPaymentFinalizationService,
    WompiReconciliationSchedulerService,
    WompiLinkExpirationService,
    WompiRetryService,
    PAYMENT_FINALIZATION_PORT,
  ],
})
export class OrdersModule {}
