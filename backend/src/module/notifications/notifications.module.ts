import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationEntity } from './entities/notification.entity';
import { CustomerNotification } from './entities/customer-notification.entity';
import { CustomerFavorite } from '../customers/entities/customer-favorite.entity';
import { Customer } from '../customers/entities/customer.entity';
import { User } from '../users/entities/user.entity';
import { UsersModule } from '../users/users.module';
import { NotificationsRepository } from './repositories/notifications.repository';
import { NotificationsService } from './services/notifications.service';
import { CustomerNotificationsService } from './services/customer-notifications.service';
import { NotificationKpiService } from './services/notification-kpi.service';
import { DefaultOrdersQueryAdapter } from './ports/default-orders-query.adapter';
import { DefaultInventoryQueryAdapter } from './ports/default-inventory-query.adapter';
import { NotificationsController } from './controllers/notifications.controller';
import { CustomerNotificationsController } from './controllers/customer-notifications.controller';
import { NOTIFICATION_PUBLISHER } from './interfaces/notification-publisher.interface';
import { ORDERS_QUERY_PORT } from './interfaces/orders-query.port';
import { INVENTORY_QUERY_PORT } from './interfaces/inventory-query.port';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      NotificationEntity,
      CustomerNotification,
      CustomerFavorite,
      Customer,
      User,
    ]),
    UsersModule,
  ],
  controllers: [NotificationsController, CustomerNotificationsController],
  providers: [
    NotificationsRepository,
    NotificationsService,
    CustomerNotificationsService,
    NotificationKpiService,
    DefaultOrdersQueryAdapter,
    DefaultInventoryQueryAdapter,
    {
      provide: NOTIFICATION_PUBLISHER,
      useExisting: NotificationsService,
    },
    {
      provide: ORDERS_QUERY_PORT,
      useExisting: DefaultOrdersQueryAdapter,
    },
    {
      provide: INVENTORY_QUERY_PORT,
      useExisting: DefaultInventoryQueryAdapter,
    },
  ],
  exports: [
    NotificationsService,
    CustomerNotificationsService,
    NotificationKpiService,
    NOTIFICATION_PUBLISHER,
    ORDERS_QUERY_PORT,
    INVENTORY_QUERY_PORT,
  ],
})
export class NotificationsModule {}
