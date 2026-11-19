import { CreateNotificationDto } from '../dto/create-notification.dto';
import { NotificationResponseDto } from '../dto/notification-response.dto';
import { EntityManager } from 'typeorm';

export const NOTIFICATION_PUBLISHER = 'NOTIFICATION_PUBLISHER';

/**
 * Contrato público exportable para la publicación de notificaciones en el ERP.
 * Desacoplado de dependencias directas de TypeORM o SQL.
 *
 * @example
 * ```ts
 * // Inyección en un servicio consumidor (ej. OrdersService / InventoryService)
 * @Injectable()
 * export class OrdersService {
 *   constructor(
 *     @Inject(NOTIFICATION_PUBLISHER)
 *     private readonly notificationPublisher: NotificationPublisher,
 *   ) {}
 *
 *   async notifyOrderDispatched(orderId: string, customerUserId: string) {
 *     return await this.notificationPublisher.publish({
 *       userId: customerUserId,
 *       module: 'ORDERS',
 *       type: 'ORDER_READY_FOR_DISPATCH',
 *       title: 'Pedido listo para despacho',
 *       message: 'Tu pedido se encuentra listo para entrega.',
 *       priority: NotificationPriority.HIGH,
 *       referenceId: orderId,
 *       referenceType: 'Order',
 *     });
 *   }
 * }
 * ```
 */
export interface NotificationPublisher {
  publish(
    dto: CreateNotificationDto,
    entityManager?: EntityManager,
  ): Promise<NotificationResponseDto>;

  create?(
    dto: CreateNotificationDto,
    entityManager?: EntityManager,
  ): Promise<NotificationResponseDto>;
}
