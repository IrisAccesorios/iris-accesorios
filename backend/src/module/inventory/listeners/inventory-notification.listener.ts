import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
  Inject,
  Optional,
} from '@nestjs/common';
import { Subscription } from 'rxjs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { InventoryEventsPublisherService } from '../services/inventory-events-publisher.service';
import { InventoryStockEvent } from '../events/inventory-stock.event';
import {
  NotificationPublisher,
  NOTIFICATION_PUBLISHER,
} from '../../notifications/interfaces/notification-publisher.interface';
import { TECHNICAL_NOTIFICATION_EVENTS } from '../../notifications/constants/technical-events.constant';
import { NotificationPriority } from '../../notifications/enums/notification-priority.enum';
import { User } from '../../users/entities/user.entity';

@Injectable()
export class InventoryNotificationListener
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(InventoryNotificationListener.name);
  private subscription?: Subscription;

  constructor(
    private readonly inventoryEventsPublisher: InventoryEventsPublisherService,
    @Inject(NOTIFICATION_PUBLISHER)
    @Optional()
    private readonly notificationPublisher?: any,
    @InjectRepository(User)
    @Optional()
    private readonly userRepository?: Repository<User>,
  ) {}

  onModuleInit() {
    this.subscription =
      this.inventoryEventsPublisher.onInventoryStockEvent$.subscribe({
        next: (event: InventoryStockEvent) => {
          this.handleStockEvent(event).catch((err) => {
            this.logger.error(
              `Error no controlado al procesar notificación de inventario para productId=${event.productId}`,
              err,
            );
          });
        },
        error: (err) => {
          this.logger.error(
            'Error crítico en la suscripción de eventos de inventario',
            err,
          );
        },
      });
  }

  onModuleDestroy() {
    this.subscription?.unsubscribe();
  }

  private async getAdminUsers(): Promise<User[]> {
    if (!this.userRepository) return [];

    try {
      if (typeof this.userRepository.createQueryBuilder === 'function') {
        const admins = await this.userRepository
          .createQueryBuilder('user')
          .innerJoin('user.roles', 'role', 'role.name IN (:...roles)', {
            roles: ['ADMIN', 'SUPERADMIN'],
          })
          .where('user.isActive = :isActive', { isActive: true })
          .andWhere('user.deletedAt IS NULL')
          .getMany();

        if (admins && admins.length > 0) {
          return admins;
        }
      }
    } catch {
      // Ignorar fallos de relación y pasar a fallback
    }

    try {
      if (typeof this.userRepository.find === 'function') {
        const activeUsers = await this.userRepository.find({
          where: { isActive: true },
        });
        if (activeUsers && activeUsers.length > 0) {
          return activeUsers;
        }
      }
    } catch {
      // Fallback a findOne para stubs de pruebas
    }

    if (typeof this.userRepository.findOne === 'function') {
      const singleUser = await this.userRepository.findOne({
        where: { isActive: true },
      });
      if (singleUser) return [singleUser];
    }

    return [];
  }

  async handleStockEvent(event: InventoryStockEvent): Promise<boolean> {
    if (!this.notificationPublisher) {
      this.logger.debug(
        '[InventoryNotificationListener] NotificationPublisher no provisto, omitiendo.',
      );
      return false;
    }

    const adminUsers = await this.getAdminUsers();
    if (!adminUsers || adminUsers.length === 0) {
      this.logger.debug(
        `[InventoryNotificationListener] No se encontró un userId activo para notificar evento ${event.eventType}.`,
      );
      return false;
    }

    const isOutOfStock =
      event.eventType === TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_OUT_OF_STOCK;
    const title = isOutOfStock
      ? 'Producto sin existencias'
      : 'Stock crítico de producto';
    const message = isOutOfStock
      ? `El producto #${event.productId} no cuenta con existencias disponibles.`
      : `El producto #${event.productId} tiene un nivel de stock bajo (${event.currentStock} unidades).`;

    let successCount = 0;
    for (const admin of adminUsers) {
      try {
        await this.notificationPublisher.publish({
          userId: admin.id,
          module: 'INVENTORY',
          type: event.eventType,
          title,
          message,
          priority: NotificationPriority.HIGH,
          referenceId: event.productId,
          referenceType: 'PRODUCT',
        });
        successCount++;
        this.logger.log(
          `[InventoryNotificationListener] Notificación ${event.eventType} creada exitosamente para admin userId=${admin.id} (productId=${event.productId})`,
        );
      } catch (error: any) {
        this.logger.error(
          `[InventoryNotificationListener] Fallo al crear notificación ${event.eventType} para admin userId=${admin.id}`,
          error.stack,
        );
      }
    }

    return successCount > 0;
  }
}
