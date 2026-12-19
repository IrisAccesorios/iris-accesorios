import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { CustomerNotification } from '../entities/customer-notification.entity';
import { CustomerFavorite } from '../../customers/entities/customer-favorite.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { NotificationType } from '../enums/notification-type.enum';
import { NotificationTab } from '../enums/notification-tab.enum';
import {
  getNotificationTab,
  getNotificationTypesForTab,
} from '../constants/notification-category-mapping';
import { getOrderStatusNotificationText } from '../constants/order-status-notification-mapping';
import { getFavoritePriceDropNotificationText } from '../constants/favorite-price-drop-notification-mapping';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import { NotificationsQueryDto } from '../dto/notifications-query.dto';
import {
  NotificationResponseDto,
  NotificationsPaginationMetaDto,
} from '../dto/notification-response.dto';
import { UnreadCountDataDto } from '../dto/unread-count-response.dto';

export interface CreateOrderStatusNotificationParams {
  customerId: string;
  orderId: string;
  orderNumber: string;
  oldStatus?: OrderStatus | string;
  newStatus: OrderStatus | string;
  customTitle?: string;
  customMessage?: string;
  actionUrl?: string;
  idempotencyKey?: string;
}

export interface CreateFavoritePriceDropNotificationParams {
  customerId: string;
  productId: string;
  commercialName: string;
  oldPrice?: number | null;
  newPrice: number;
  discountPercentage?: number | null;
  eventId?: string;
  idempotencyKey?: string;
  customTitle?: string;
  customMessage?: string;
  actionUrl?: string;
  skipFavoriteCheck?: boolean;
}

export interface NotifyPriceDropForProductParams {
  productId: string;
  commercialName: string;
  oldPrice: number;
  newPrice: number;
  discountPercentage?: number | null;
  eventId?: string;
}

@Injectable()
export class CustomerNotificationsService {
  private readonly logger = new Logger(CustomerNotificationsService.name);

  constructor(
    @InjectRepository(CustomerNotification)
    private readonly notificationRepo: Repository<CustomerNotification>,
    @Optional()
    @InjectRepository(CustomerFavorite)
    private readonly favoriteRepo?: Repository<CustomerFavorite>,
    @Optional()
    @InjectRepository(Customer)
    private readonly customerRepo?: Repository<Customer>,
  ) {}

  private async isCustomerEligibleForNotification(
    customerId: string,
  ): Promise<boolean> {
    if (!this.customerRepo || typeof this.customerRepo.findOne !== 'function') {
      return true;
    }
    const customer = await this.customerRepo.findOne({
      where: { id: customerId, isActive: true, deletedAt: IsNull() },
      select: ['id', 'isActive', 'deletedAt'],
      withDeleted: true,
    });
    if (!customer || !customer.isActive || customer.deletedAt) {
      this.logger.debug(
        `Notificación omitida para cliente inactivo o dado de baja: customerId=${customerId}`,
      );
      return false;
    }
    return true;
  }

  /**
   * Obtiene la lista paginada de notificaciones para el cliente autenticado,
   * aplicando filtros por pestaña (ORDERS, OFFERS, SYSTEM, ALL) y estado de lectura.
  /**
   * Obtiene la lista paginada de notificaciones para el cliente autenticado,
   * aplicando filtros por type opcional, por pestaña (ORDERS, OFFERS, SYSTEM, ALL) y estado de lectura.
   */
  async findAll(
    customerId: string,
    query: NotificationsQueryDto = {},
  ): Promise<{
    notifications: NotificationResponseDto[];
    meta: NotificationsPaginationMetaDto;
  }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));
    const skip = (page - 1) * limit;

    const qb = this.notificationRepo
      .createQueryBuilder('notification')
      .where('notification.customer_id = :customerId', { customerId });

    // 1. Prioridad: Filtrado por type específico si fue provisto
    if (query.type) {
      qb.andWhere('notification.type = :type', { type: query.type });
    } else {
      // 2. Si no hay type, filtrar por pestaña si no es ALL
      const typesForTab = getNotificationTypesForTab(query.tab);
      if (typesForTab && typesForTab.length > 0) {
        qb.andWhere('notification.type IN (:...typesForTab)', { typesForTab });
      }
      // 3. Si no hay type y tab es ALL o undefined, NO se restringe por tipo (trae todas)
    }

    // Filtrado por estado de lectura si fue provisto
    if (query.isRead !== undefined) {
      qb.andWhere('notification.is_read = :isRead', { isRead: query.isRead });
    }

    // Ordenamiento cronológico descendente y paginación
    qb.orderBy('notification.created_at', 'DESC').skip(skip).take(limit);

    const [entities, total] = await qb.getManyAndCount();

    // Contador global de no leídas para insignias
    const unreadCount = await this.notificationRepo.count({
      where: { customerId, isRead: false },
    });

    const totalPages = Math.ceil(total / limit) || 0;

    const notifications =
      entities && entities.length > 0
        ? entities.map((entity) => this.mapToItemResponseDto(entity))
        : [];

    return {
      notifications,
      meta: {
        total,
        page,
        limit,
        totalPages,
        unreadCount,
      },
    };
  }

  /**
   * Obtiene el contador total de notificaciones no leídas para insignias (Badge Count),
   * incluyendo opcionalmente el desglose por tipo y por pestaña para UI badges.
   */
  async getUnreadCount(customerId: string): Promise<UnreadCountDataDto> {
    // 1. Conteo escalar eficiente en O(1) vía COUNT(*) sobre índice parcial
    const unreadCount = await this.notificationRepo.count({
      where: { customerId, isRead: false },
    });

    const emptyBreakdown = {
      [NotificationType.ORDER_STATUS_CHANGED]: 0,
      [NotificationType.FAVORITE_PRICE_DROPPED]: 0,
      [NotificationType.SYSTEM_ANNOUNCEMENT]: 0,
    };

    const emptyTabBreakdown = {
      [NotificationTab.ORDERS]: 0,
      [NotificationTab.OFFERS]: 0,
      [NotificationTab.SYSTEM]: 0,
    };

    // 2. Optimización de cortocircuito: si no hay no leídas, evitar consulta secundaria GROUP BY
    if (unreadCount === 0) {
      return {
        unreadCount: 0,
        breakdown: emptyBreakdown,
        tabBreakdown: emptyTabBreakdown,
      };
    }

    // 3. Desglose agregado por type sin cargar filas en memoria
    const rawBreakdown = await this.notificationRepo
      .createQueryBuilder('notification')
      .select('notification.type', 'type')
      .addSelect('COUNT(*)', 'count')
      .where(
        'notification.customer_id = :customerId AND notification.is_read = false',
        { customerId },
      )
      .groupBy('notification.type')
      .getRawMany();

    const breakdown = { ...emptyBreakdown };

    for (const row of rawBreakdown) {
      if (row.type in breakdown) {
        breakdown[row.type as NotificationType] =
          parseInt(String(row.count), 10) || 0;
      }
    }

    const tabBreakdown = {
      [NotificationTab.ORDERS]:
        breakdown[NotificationType.ORDER_STATUS_CHANGED] || 0,
      [NotificationTab.OFFERS]:
        breakdown[NotificationType.FAVORITE_PRICE_DROPPED] || 0,
      [NotificationTab.SYSTEM]:
        breakdown[NotificationType.SYSTEM_ANNOUNCEMENT] || 0,
    };

    return {
      unreadCount,
      breakdown,
      tabBreakdown,
    };
  }

  /**
   * Marca una notificación individual como leída.
   * Valida estrictamente que pertenezca al cliente autenticado para evitar IDOR.
   */
  async markAsRead(
    customerId: string,
    notificationId: string,
  ): Promise<NotificationResponseDto> {
    const notification = await this.notificationRepo.findOne({
      where: { id: notificationId, customerId },
    });

    if (!notification) {
      throw new NotFoundException('NOTIFICATION_NOT_FOUND');
    }

    if (!notification.isRead) {
      notification.isRead = true;
      notification.readAt = new Date();
      await this.notificationRepo.save(notification);
    }

    return this.mapToItemResponseDto(notification);
  }

  /**
   * Marca todas las notificaciones pendientes del cliente autenticado como leídas en lote.
   * Ejecuta una única operación SQL UPDATE atómica sin cargar entidades en memoria Node.js O(1),
   * garantizando aislamiento estricto por customerId y aprovechando el índice parcial unread.
   *
   * @param customerId - Identificador del cliente autenticado (extraído de JWT)
   * @returns Objeto con la cantidad de notificaciones actualizadas ({ updatedCount: number })
   */
  async markAllAsRead(customerId: string): Promise<{ updatedCount: number }> {
    const result = await this.notificationRepo.update(
      { customerId, isRead: false },
      { isRead: true, readAt: new Date() },
    );

    return { updatedCount: result.affected ?? 0 };
  }

  /**
   * MÉTODO INTERNO: Crea y persiste una notificación de cambio de estado de orden.
   * Invocado por listeners o casos de uso de Orders, nunca expuesto por POST público.
   */
  async createOrderStatusNotification(
    params: CreateOrderStatusNotificationParams,
  ): Promise<CustomerNotification | null> {
    if (
      !params.customerId ||
      !params.orderId ||
      !params.orderNumber ||
      !params.newStatus
    ) {
      throw new BadRequestException(
        'Datos incompletos para crear notificación de cambio de estado de orden',
      );
    }

    if (params.oldStatus && params.oldStatus === params.newStatus) {
      this.logger.debug(
        `Notificación de orden omitida: el estado no cambió para orderNumber=${params.orderNumber} (${params.newStatus})`,
      );
      return null;
    }

    if (!(await this.isCustomerEligibleForNotification(params.customerId))) {
      return null;
    }

    const { title: defaultTitle, message: defaultMessage } =
      getOrderStatusNotificationText(params.orderNumber, params.newStatus);

    const title = params.customTitle || defaultTitle;
    const message = params.customMessage || defaultMessage;
    const actionUrl =
      params.actionUrl || `/cuenta/pedidos/${params.orderNumber}`;

    const metadata: Record<string, any> = {
      orderNumber: params.orderNumber,
      newStatus: params.newStatus,
    };
    if (params.oldStatus) {
      metadata.oldStatus = params.oldStatus;
    }

    const notification = this.notificationRepo.create({
      customerId: params.customerId,
      orderId: params.orderId,
      productId: null,
      type: NotificationType.ORDER_STATUS_CHANGED,
      title,
      message,
      metadata,
      actionUrl,
      idempotencyKey: params.idempotencyKey || null,
      isRead: false,
      readAt: null,
    });

    let saved: CustomerNotification;
    if (params.idempotencyKey) {
      await this.notificationRepo
        .createQueryBuilder()
        .insert()
        .into(CustomerNotification)
        .values(notification)
        .orIgnore()
        .execute();
      const persisted = await this.notificationRepo.findOne({
        where: {
          customerId: params.customerId,
          idempotencyKey: params.idempotencyKey,
        },
      });
      if (!persisted)
        throw new Error('No se encontró la notificación idempotente');
      saved = persisted;
    } else {
      saved = await this.notificationRepo.save(notification);
    }
    this.logger.log(
      `Notificación de orden creada: id=${saved.id}, customerId=${params.customerId}, order=${params.orderNumber}`,
    );
    return saved;
  }

  /**
   * MÉTODO INTERNO: Crea y persiste una notificación de reducción de precio en un favorito.
   * Invocado por listeners de catálogo / promociones, nunca expuesto por POST público.
   * Garantiza idempotencia por eventId y suprime la alerta si el cliente ya no tiene el producto en favoritos.
   */
  async createFavoritePriceDropNotification(
    params: CreateFavoritePriceDropNotificationParams,
  ): Promise<CustomerNotification | null> {
    if (
      !params.customerId ||
      !params.productId ||
      !params.commercialName ||
      params.newPrice === undefined ||
      params.newPrice === null
    ) {
      throw new BadRequestException(
        'Datos incompletos para crear notificación de oferta en producto favorito',
      );
    }

    if (!(await this.isCustomerEligibleForNotification(params.customerId))) {
      return null;
    }

    const idempotencyKey =
      params.idempotencyKey ||
      (params.eventId
        ? params.eventId.includes(params.customerId)
          ? params.eventId
          : `${params.eventId}_${params.customerId}`
        : null);

    if (!params.skipFavoriteCheck && this.favoriteRepo) {
      const favoriteExists = await this.favoriteRepo.count({
        where: { customerId: params.customerId, productId: params.productId },
      });

      if (favoriteExists === 0) {
        this.logger.debug(
          `Notificación de rebaja omitida: el producto ${params.productId} ya no está en favoritos del cliente ${params.customerId}`,
        );
        return null;
      }
    }

    const {
      title: defaultTitle,
      message: defaultMessage,
      discountPercentage,
    } = getFavoritePriceDropNotificationText({
      commercialName: params.commercialName,
      oldPrice: params.oldPrice,
      newPrice: params.newPrice,
      discountPercentage: params.discountPercentage,
    });

    const title = params.customTitle || defaultTitle;
    const message = params.customMessage || defaultMessage;
    const actionUrl = params.actionUrl || `/productos/${params.productId}`;

    const metadata: Record<string, any> = {
      productId: params.productId,
      commercialName: params.commercialName,
      newPrice: Number(params.newPrice),
    };

    if (params.oldPrice !== undefined && params.oldPrice !== null) {
      metadata.oldPrice = Number(params.oldPrice);
    }
    if (discountPercentage !== undefined) {
      metadata.discountPercentage = discountPercentage;
    }
    if (params.eventId) {
      metadata.eventId = params.eventId;
    }
    if (idempotencyKey) {
      metadata.idempotencyKey = idempotencyKey;
    }

    const notification = this.notificationRepo.create({
      customerId: params.customerId,
      orderId: null,
      productId: params.productId,
      type: NotificationType.FAVORITE_PRICE_DROPPED,
      title,
      message,
      metadata,
      actionUrl,
      idempotencyKey: idempotencyKey || null,
      isRead: false,
      readAt: null,
    });

    let saved: CustomerNotification;
    if (idempotencyKey) {
      const insertResult = await this.notificationRepo
        .createQueryBuilder()
        .insert()
        .into(CustomerNotification)
        .values(notification)
        .orIgnore()
        .execute();

      const isInserted =
        insertResult &&
        ((insertResult.raw && insertResult.raw.length > 0) ||
          (insertResult.identifiers &&
            insertResult.identifiers.length > 0 &&
            insertResult.identifiers[0]?.id));

      if (!isInserted) {
        this.logger.debug(
          `Notificación de favorito duplicada omitida por idempotencyKey=${idempotencyKey} para customerId=${params.customerId}`,
        );
        return null;
      }

      const persisted = await this.notificationRepo.findOne({
        where: { customerId: params.customerId, idempotencyKey },
      });
      saved = persisted || notification;
    } else {
      saved = await this.notificationRepo.save(notification);
    }

    this.logger.log(
      `Notificación de precio favorito creada: id=${saved.id}, customerId=${params.customerId}, product=${params.productId}`,
    );
    return saved;
  }

  async notifyPriceDropForProduct(
    params: NotifyPriceDropForProductParams,
  ): Promise<CustomerNotification[]> {
    if (!this.favoriteRepo) {
      this.logger.warn(
        `favoriteRepo no está disponible para notificar rebaja de producto ${params.productId}`,
      );
      return [];
    }

    const favorites = await this.favoriteRepo.find({
      where: { productId: params.productId },
      select: ['customerId'],
    });

    if (!favorites || favorites.length === 0) {
      return [];
    }

    let uniqueCustomerIds = Array.from(
      new Set(favorites.map((f) => f.customerId)),
    );

    if (
      uniqueCustomerIds.length > 0 &&
      this.customerRepo &&
      typeof this.customerRepo.find === 'function'
    ) {
      const activeCustomers = await this.customerRepo.find({
        where: {
          id: In(uniqueCustomerIds),
          isActive: true,
          deletedAt: IsNull(),
        },
        select: ['id', 'isActive', 'deletedAt'],
      });
      const activeIds = new Set(
        (activeCustomers || [])
          .filter((c) => c.isActive && !c.deletedAt)
          .map((c) => c.id),
      );
      uniqueCustomerIds = uniqueCustomerIds.filter((id) => activeIds.has(id));
    }

    const eventId = params.eventId || randomUUID();
    const createdNotifications: CustomerNotification[] = [];

    for (const customerId of uniqueCustomerIds) {
      try {
        const notif = await this.createFavoritePriceDropNotification({
          customerId,
          productId: params.productId,
          commercialName: params.commercialName,
          oldPrice: params.oldPrice,
          newPrice: params.newPrice,
          discountPercentage: params.discountPercentage,
          eventId,
        });

        if (notif) {
          createdNotifications.push(notif);
        }
      } catch (err: any) {
        this.logger.error(
          `Error al crear notificación de rebaja para customerId=${customerId}, productId=${params.productId}: ${err.message}`,
          err.stack,
        );
      }
    }

    return createdNotifications;
  }

  /**
   * Mapea la entidad CustomerNotification a su DTO enriquecido de respuesta.
   */
  private mapToItemResponseDto(
    entity: CustomerNotification,
  ): NotificationResponseDto {
    const orderRef =
      entity.orderId || entity.metadata?.orderNumber
        ? {
            id: entity.orderId ?? undefined,
            orderNumber: entity.metadata?.orderNumber ?? undefined,
          }
        : null;

    const productRef =
      entity.productId || entity.metadata?.commercialName
        ? {
            id: entity.productId ?? undefined,
            commercialName: entity.metadata?.commercialName ?? undefined,
            price:
              entity.metadata?.newPrice !== undefined
                ? Number(entity.metadata.newPrice)
                : undefined,
          }
        : null;

    return {
      id: entity.id,
      type: entity.type,
      tab: getNotificationTab(entity.type),
      title: entity.title,
      message: entity.message,
      orderRef,
      productRef,
      metadata: entity.metadata ?? null,
      actionUrl: entity.actionUrl ?? null,
      isRead: entity.isRead,
      readAt: entity.readAt ?? null,
      createdAt: entity.createdAt,
    };
  }
}
