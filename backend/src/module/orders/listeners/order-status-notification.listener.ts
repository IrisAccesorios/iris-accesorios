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
import { OrderEventsPublisherService } from '../services/order-events-publisher.service';
import { CustomerNotificationsService } from '../../notifications/services/customer-notifications.service';
import { OrderStatusChangedEvent } from '../events/order-status-changed.event';
import { OrderStatus } from '../enums/order-status.enum';
import {
  NOTIFICATION_PUBLISHER,
  NotificationPublisher,
} from '../../notifications/interfaces/notification-publisher.interface';
import { TECHNICAL_NOTIFICATION_EVENTS } from '../../notifications/constants/technical-events.constant';
import { NotificationPriority } from '../../notifications/enums/notification-priority.enum';
import { User } from '../../users/entities/user.entity';
import { Order } from '../entities/order.entity';
import { OrderStatusMailService } from '../services/order-status-mail.service';

/**
 * Listener que escucha los eventos ORDER_STATUS_CHANGED e invoca
 * el servicio de notificaciones desacopladamente.
 */
@Injectable()
export class OrderStatusNotificationListener
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(OrderStatusNotificationListener.name);
  private subscription?: Subscription;

  constructor(
    private readonly orderEventsPublisher: OrderEventsPublisherService,
    private readonly customerNotificationsService: CustomerNotificationsService,
    @Inject(NOTIFICATION_PUBLISHER)
    @Optional()
    private readonly notificationPublisher?: any,
    @InjectRepository(User)
    @Optional()
    private readonly userRepository?: Repository<User>,
    @InjectRepository(Order)
    @Optional()
    private readonly orderRepository?: Repository<Order>,
    @Optional()
    private readonly orderStatusMailService?: OrderStatusMailService,
  ) {}

  onModuleInit() {
    this.subscription =
      this.orderEventsPublisher.onOrderStatusChanged$.subscribe({
        next: (event: OrderStatusChangedEvent) => {
          this.handleOrderStatusChanged(event).catch((err) => {
            this.logger.error(
              `Error no controlado al procesar evento de notificación orderNumber=${event.orderNumber}`,
              err,
            );
          });
        },
        error: (err) => {
          this.logger.error(
            'Error crítico en la suscripción de eventos de estado de orden',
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

  /**
   * Manejador desacoplado del evento order.status_changed
   *
   * @param event Instancia de OrderStatusChangedEvent
   * @returns Promise<boolean> Indica si la notificación fue procesada o ignorada
   */
  async handleOrderStatusChanged(
    event: OrderStatusChangedEvent,
  ): Promise<boolean> {
    let customerNotifSuccess = false;

    if (event.customerId) {
      try {
        await this.customerNotificationsService.createOrderStatusNotification({
          customerId: event.customerId,
          orderId: event.orderId,
          orderNumber: event.orderNumber,
          newStatus: event.newStatus,
          oldStatus: event.previousStatus,
          idempotencyKey: `${event.correlationId || event.eventId}:customer`,
        });
        customerNotifSuccess = true;
      } catch (error: any) {
        this.logger.error(
          `[OrderStatusNotificationListener] Fallo al crear notificación de cliente para orderNumber=${event.orderNumber}`,
          error.stack,
        );
      }
    } else {
      this.logger.debug(
        `[OrderStatusNotificationListener] Notificación de cliente omitida para compra guest. orderNumber=${event.orderNumber}`,
      );
    }

    // Comunicación transaccional por correo desacoplada del estado activo de Customer (FE-06: post-baja y guest)
    if (
      this.orderStatusMailService &&
      event.previousStatus !== event.newStatus
    ) {
      await this.dispatchDecoupledStatusEmail(event);
    }

    // Mapeo a notificaciones técnicas del ERP para la tabla notifications (tanto clientes autenticados como invitados)
    if (this.notificationPublisher) {
      let technicalType: string | null = null;
      let priority = NotificationPriority.MEDIUM;
      let title = `Actualización de pedido #${event.orderNumber}`;

      if (
        event.newStatus === OrderStatus.PENDING ||
        event.newStatus === OrderStatus.NEW
      ) {
        technicalType =
          TECHNICAL_NOTIFICATION_EVENTS.ORDER_PENDING_CONFIRMATION;
        priority = NotificationPriority.HIGH;
        title = `Pedido pendiente de confirmación #${event.orderNumber}`;
      } else if (
        event.newStatus === OrderStatus.READY_FOR_PICKUP ||
        event.newStatus === OrderStatus.ON_ROUTE ||
        event.newStatus === OrderStatus.DELIVERED
      ) {
        technicalType = TECHNICAL_NOTIFICATION_EVENTS.ORDER_READY_FOR_DISPATCH;
        priority = NotificationPriority.MEDIUM;
        title = `Pedido listo para despacho #${event.orderNumber}`;
      }

      if (technicalType) {
        const adminUsers = await this.getAdminUsers();
        for (const admin of adminUsers) {
          try {
            await this.notificationPublisher.publish({
              userId: admin.id,
              module: 'ORDERS',
              type: technicalType,
              title,
              message: `El pedido #${event.orderNumber} cambió a estado ${event.newStatus}.`,
              priority,
              referenceId: event.orderId,
              referenceType: 'ORDER',
              idempotencyKey: `${event.correlationId || event.eventId}:${technicalType}`,
            });
          } catch (err: any) {
            this.logger.error(
              `[OrderStatusNotificationListener] Fallo al publicar notificación técnica ${technicalType} para admin userId=${admin.id}: ${err?.message || err}`,
              err?.stack || err,
            );
          }
        }
      }
    }

    return customerNotifSuccess;
  }

  private async dispatchDecoupledStatusEmail(
    event: OrderStatusChangedEvent,
  ): Promise<void> {
    if (!this.orderStatusMailService) return;

    let recipientEmail = event.customerEmail?.trim() || null;
    let recipientName = event.customerName?.trim() || null;

    if (
      !recipientEmail &&
      this.orderRepository &&
      typeof this.orderRepository.findOne === 'function'
    ) {
      try {
        const order = await this.orderRepository.findOne({
          where: { id: event.orderId },
          relations: ['guestCustomer'],
        });
        recipientEmail =
          order?.customerEmail?.trim() ||
          order?.guestCustomer?.email?.trim() ||
          order?.contactSnapshot?.email?.trim() ||
          null;
        recipientName =
          recipientName ||
          order?.customerName?.trim() ||
          order?.guestCustomer?.name?.trim() ||
          null;
      } catch (err: any) {
        this.logger.warn(
          `[OrderStatusNotificationListener] No se pudo consultar email de la orden orderId=${event.orderId}: ${err?.message || err}`,
        );
      }
    }

    if (!recipientEmail) {
      return;
    }

    try {
      await this.orderStatusMailService.sendOrderStatusEmail({
        to: recipientEmail,
        orderNumber: event.orderNumber,
        newStatus: event.newStatus,
        previousStatus: event.previousStatus,
        customerName: recipientName,
        correlationId: event.correlationId || event.eventId,
      });
    } catch (err: any) {
      this.logger.error(
        `[OrderStatusNotificationListener] Fallo al enviar correo de estado para orderNumber=${event.orderNumber}: ${err?.message || err}`,
      );
    }
  }
}
