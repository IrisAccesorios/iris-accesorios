// src/modules/inventory/inventory.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Inventory } from './entities/inventory.entity';
import { InventoryDetail } from './entities/inventory-detail.entity';
import { InventoryMovement } from './entities/inventory-movement.entity';
import { Product } from '../products/entities/product.entity';
import { ProductVariantConfig } from '../products/entities/product-variant-config.entity';
import { User } from '../users/entities/user.entity';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { InventoryRepository } from './repositories/inventory.repository';
import { InventoryDetailRepository } from './repositories/inventory-detail.repository';
import { InventoryMovementRepository } from './repositories/inventory-movement.repository';
import { InventoryReservation } from './entities/inventory-reservation.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { InventoryEventsPublisherService } from './services/inventory-events-publisher.service';
import { InventoryNotificationListener } from './listeners/inventory-notification.listener';
import { InventoryAvailabilityService } from './services/inventory-availability.service';
import { InventoryExpirationSchedulerService } from './services/inventory-expiration-scheduler.service';
import { InventoryReconciliationService } from './services/inventory-reconciliation.service';
import { InventoryReconciliationSchedulerService } from './services/inventory-reconciliation-scheduler.service';

@Module({
  imports: [
    NotificationsModule,
    TypeOrmModule.forFeature([
      Inventory,
      InventoryDetail,
      InventoryMovement,
      InventoryReservation,
      Product,
      ProductVariantConfig,
      User,
    ]),
  ],
  controllers: [InventoryController],
  providers: [
    InventoryService,
    InventoryAvailabilityService,
    InventoryExpirationSchedulerService,
    InventoryReconciliationService,
    InventoryReconciliationSchedulerService,
    InventoryRepository,
    InventoryDetailRepository,
    InventoryMovementRepository,
    InventoryEventsPublisherService,
    InventoryNotificationListener,
  ],
  exports: [
    InventoryService,
    InventoryAvailabilityService,
    InventoryExpirationSchedulerService,
    InventoryReconciliationService,
    InventoryReconciliationSchedulerService,
    InventoryRepository,
    InventoryDetailRepository,
    InventoryMovementRepository,
    InventoryEventsPublisherService,
    InventoryNotificationListener,
    TypeOrmModule,
  ],
})
export class InventoryModule {}
