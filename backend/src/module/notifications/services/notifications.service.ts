import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import { NotificationPublisher } from '../interfaces/notification-publisher.interface';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { CreateNotificationDto } from '../dto/create-notification.dto';
import { GetNotificationsQueryDto } from '../dto/get-notifications-query.dto';
import { GetUnreadNotificationsQueryDto } from '../dto/get-unread-notifications-query.dto';
import { MarkNotificationsAsReadDto } from '../dto/mark-notifications-as-read.dto';
import { BatchUpdateResultDto } from '../dto/batch-update-result.dto';
import { ReadAllNotificationsResponseDto } from '../dto/read-all-notifications-response.dto';
import { NotificationDetailResponseDto } from '../dto/notification-detail-response.dto';
import { UnreadCountResponseDto } from '../dto/unread-count-response.dto';
import { NotificationEntity } from '../entities/notification.entity';
import {
  NotificationResponseDto,
  PaginationMetaDto,
} from '../dto/notification-response.dto';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';
import { resolveUserAllowedNotificationModules } from '../constants/notification-category-mapping';

const VALID_ERP_MODULES = new Set(['ORDERS', 'INVENTORY', 'CUSTOMERS']);

@Injectable()
export class NotificationsService implements NotificationPublisher {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly notificationsRepository: NotificationsRepository,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  private mapToResponseDto(
    entity: NotificationEntity,
  ): NotificationResponseDto {
    return {
      id: entity.id,
      type: entity.type as any,
      tab: 'NOTIFICATIONS' as any,
      title: entity.title,
      message: entity.message,
      priority: entity.priority,
      status: entity.status,
      isRead: entity.isRead,
      readAt: entity.readAt || null,
      createdAt: entity.createdAt,
      referenceId: entity.referenceId || null,
      referenceType: entity.referenceType || null,
      module: entity.module,
    };
  }

  async publish(
    dto: CreateNotificationDto,
    entityManager?: EntityManager,
  ): Promise<NotificationResponseDto> {
    const uppercaseModule = (dto.module || '').trim().toUpperCase();
    if (!VALID_ERP_MODULES.has(uppercaseModule)) {
      throw new BadRequestException(
        `El módulo '${dto.module}' no pertenece al catálogo válido de la aplicación`,
      );
    }

    const hasRefId =
      dto.referenceId !== undefined &&
      dto.referenceId !== null &&
      String(dto.referenceId).trim() !== '';
    const hasRefType =
      dto.referenceType !== undefined &&
      dto.referenceType !== null &&
      String(dto.referenceType).trim() !== '';

    if ((hasRefId && !hasRefType) || (!hasRefId && hasRefType)) {
      throw new BadRequestException(
        'referenceId y referenceType deben estar ambos presentes o ambos ausentes',
      );
    }

    const userRepo = entityManager
      ? entityManager.getRepository(User)
      : this.userRepository;
    const targetUser = await userRepo.findOne({ where: { id: dto.userId } });

    if (!targetUser) {
      throw new NotFoundException(
        `Usuario destinatario con ID ${dto.userId} no existe`,
      );
    }

    const notificationToCreate: Partial<NotificationEntity> = {
      userId: dto.userId,
      module: uppercaseModule,
      type: dto.type,
      title: dto.title,
      message: dto.message,
      priority: dto.priority || NotificationPriority.MEDIUM,
      status: dto.status || NotificationStatus.NEW,
      isRead: false,
      readAt: null,
      referenceId: hasRefId ? dto.referenceId : null,
      referenceType: hasRefType ? dto.referenceType : null,
      idempotencyKey: dto.idempotencyKey || null,
    };

    const createdEntity = await this.notificationsRepository.createNotification(
      notificationToCreate,
      entityManager,
    );

    this.logger.log(
      `[Publish] Notificación creada exitosamente id:${createdEntity.id} para userId:${dto.userId} | module:${uppercaseModule}`,
    );

    return this.mapToResponseDto(createdEntity);
  }

  async create(
    dto: CreateNotificationDto,
    entityManager?: EntityManager,
  ): Promise<NotificationResponseDto> {
    return await this.publish(dto, entityManager);
  }

  private isAdminUser(permissions?: string[], roles?: string[]): boolean {
    if (roles?.includes('ADMIN') || roles?.includes('SUPERADMIN')) {
      return true;
    }
    if (
      permissions?.includes('notifications.admin') ||
      permissions?.includes('notifications.manage.all')
    ) {
      return true;
    }
    return false;
  }

  async findAll(
    userId: string,
    query: GetNotificationsQueryDto,
    permissions?: string[],
    roles?: string[],
    modulePermissions?: Array<string | any>,
    isPrivileged?: boolean,
  ): Promise<{
    items: NotificationEntity[];
    meta: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      totalItems: number;
      itemCount: number;
      itemsPerPage: number;
      currentPage: number;
    };
    unreadCount: number;
  }> {
    const isAdmin =
      this.isAdminUser(permissions, roles) || isPrivileged === true;
    let allowedModules: string[] | null | undefined = undefined;
    if (
      modulePermissions !== undefined ||
      isPrivileged !== undefined ||
      roles !== undefined ||
      permissions !== undefined
    ) {
      allowedModules = resolveUserAllowedNotificationModules({
        roles,
        permissions,
        modulePermissions,
        isPrivileged,
      });
    }

    const [items, totalItems] =
      await this.notificationsRepository.findAllPaginated({
        userId,
        query,
        isAdmin,
        allowedModules,
      });

    const unreadCount = await this.notificationsRepository.countUnread(
      userId,
      allowedModules,
    );

    const itemsPerPage = query.limit;
    const currentPage = query.page;
    const totalPages =
      totalItems > 0 ? Math.ceil(totalItems / itemsPerPage) : 0;

    return {
      items,
      meta: {
        total: totalItems,
        page: currentPage,
        limit: itemsPerPage,
        totalPages,
        totalItems,
        itemCount: items.length,
        itemsPerPage,
        currentPage,
      },
      unreadCount,
    };
  }

  async findUnread(
    userId: string,
    query: GetUnreadNotificationsQueryDto,
    permissions?: string[],
    roles?: string[],
    modulePermissions?: Array<string | any>,
    isPrivileged?: boolean,
  ): Promise<{ items: NotificationEntity[]; meta: PaginationMetaDto }> {
    const unreadQuery: GetNotificationsQueryDto = {
      ...query,
      isRead: false,
    };

    return await this.findAll(
      userId,
      unreadQuery,
      permissions,
      roles,
      modulePermissions,
      isPrivileged,
    );
  }

  async findOne(
    id: string,
    userId: string,
    permissions?: string[],
    roles?: string[],
    modulePermissions?: Array<string | any>,
    isPrivileged?: boolean,
  ): Promise<NotificationDetailResponseDto> {
    const isAdmin =
      this.isAdminUser(permissions, roles) || isPrivileged === true;
    let allowedModules: string[] | null | undefined = undefined;
    if (
      modulePermissions !== undefined ||
      isPrivileged !== undefined ||
      roles !== undefined ||
      permissions !== undefined
    ) {
      allowedModules = resolveUserAllowedNotificationModules({
        roles,
        permissions,
        modulePermissions,
        isPrivileged,
      });
    }

    const notification = await this.notificationsRepository.findById(
      id,
      userId,
      isAdmin,
      allowedModules,
    );

    if (!notification) {
      this.logger.warn(
        `[FindOne] Anti-enumeration 404: id:${id} no encontrado para userId:${userId}`,
      );
      throw new NotFoundException('Notificación no encontrada');
    }

    return {
      id: notification.id,
      userId: notification.userId,
      module: notification.module,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      priority: notification.priority,
      status: notification.status,
      isRead: notification.isRead,
      readAt: notification.readAt || null,
      referenceId: notification.referenceId || null,
      referenceType: notification.referenceType || null,
      createdAt: notification.createdAt,
      updatedAt: notification.updatedAt,
    };
  }

  async getUnreadCount(
    userId: string,
    permissions?: string[],
    roles?: string[],
    modulePermissions?: Array<string | any>,
    isPrivileged?: boolean,
  ): Promise<UnreadCountResponseDto> {
    let allowedModules: string[] | null | undefined = undefined;
    if (
      modulePermissions !== undefined ||
      isPrivileged !== undefined ||
      roles !== undefined ||
      permissions !== undefined
    ) {
      allowedModules = resolveUserAllowedNotificationModules({
        roles,
        permissions,
        modulePermissions,
        isPrivileged,
      });
    }

    const count = await this.notificationsRepository.countUnread(
      userId,
      allowedModules,
    );
    return {
      count,
      success: true,
      data: {
        unreadCount: count,
        count,
      },
    };
  }

  async markAsRead(
    id: string,
    userId: string,
    permissions?: string[],
    roles?: string[],
    modulePermissions?: Array<string | any>,
    isPrivileged?: boolean,
  ): Promise<NotificationEntity> {
    const isAdmin =
      this.isAdminUser(permissions, roles) || isPrivileged === true;
    let allowedModules: string[] | null | undefined = undefined;
    if (
      modulePermissions !== undefined ||
      isPrivileged !== undefined ||
      roles !== undefined ||
      permissions !== undefined
    ) {
      allowedModules = resolveUserAllowedNotificationModules({
        roles,
        permissions,
        modulePermissions,
        isPrivileged,
      });
    }

    const updated = await this.notificationsRepository.markAsRead(
      id,
      userId,
      isAdmin,
      allowedModules,
    );

    if (!updated) {
      this.logger.warn(
        `[MarkAsRead] Anti-enumeration 404: id:${id} no encontrado para userId:${userId}`,
      );
      throw new NotFoundException('Notificación no encontrada');
    }

    this.logger.log(
      `[MarkAsRead] Notificación id:${id} marcada como leída por userId:${userId}`,
    );
    return updated;
  }

  async markBatchAsRead(
    userId: string,
    dto: MarkNotificationsAsReadDto,
    entityManager?: EntityManager,
    permissions?: string[],
    roles?: string[],
    modulePermissions?: Array<string | any>,
    isPrivileged?: boolean,
  ): Promise<BatchUpdateResultDto> {
    const isAdmin =
      this.isAdminUser(permissions, roles) || isPrivileged === true;
    let allowedModules: string[] | null | undefined = undefined;
    if (
      modulePermissions !== undefined ||
      isPrivileged !== undefined ||
      roles !== undefined ||
      permissions !== undefined
    ) {
      allowedModules = resolveUserAllowedNotificationModules({
        roles,
        permissions,
        modulePermissions,
        isPrivileged,
      });
    }

    const result =
      await this.notificationsRepository.markBatchAsReadTransactional(
        userId,
        dto.notificationIds,
        entityManager,
        allowedModules,
        isAdmin,
      );

    this.logger.log(
      `[MarkBatchAsRead] Audit: userId:${userId} requestedCount:${result.requestedCount} updatedCount:${result.updatedCount} alreadyReadCount:${result.alreadyReadCount}`,
    );

    return {
      requestedCount: result.requestedCount,
      updatedCount: result.updatedCount,
      alreadyReadCount: result.alreadyReadCount,
      affectedCount: result.updatedCount,
    };
  }

  async markAllAsRead(
    userId: string,
    entityManager?: EntityManager,
    permissions?: string[],
    roles?: string[],
    modulePermissions?: Array<string | any>,
    isPrivileged?: boolean,
  ): Promise<ReadAllNotificationsResponseDto> {
    const isAdmin =
      this.isAdminUser(permissions, roles) || isPrivileged === true;
    let allowedModules: string[] | null | undefined = undefined;
    if (
      modulePermissions !== undefined ||
      isPrivileged !== undefined ||
      roles !== undefined ||
      permissions !== undefined
    ) {
      allowedModules = resolveUserAllowedNotificationModules({
        roles,
        permissions,
        modulePermissions,
        isPrivileged,
      });
    }

    const updatedCount = await this.notificationsRepository.markAllAsRead(
      userId,
      entityManager,
      allowedModules,
      isAdmin,
    );
    const unreadCount = await this.notificationsRepository.countUnread(
      userId,
      allowedModules,
    );

    this.logger.log(
      `[MarkAllAsRead] Audit: userId:${userId} updatedCount:${updatedCount} unreadCount:${unreadCount}`,
    );

    return {
      updatedCount,
      unreadCount,
    };
  }

  async softDelete(
    id: string,
    userId: string,
    permissions?: string[],
    roles?: string[],
    modulePermissions?: Array<string | any>,
    isPrivileged?: boolean,
  ): Promise<void> {
    const isAdmin =
      this.isAdminUser(permissions, roles) || isPrivileged === true;
    let allowedModules: string[] | null | undefined = undefined;
    if (
      modulePermissions !== undefined ||
      isPrivileged !== undefined ||
      roles !== undefined ||
      permissions !== undefined
    ) {
      allowedModules = resolveUserAllowedNotificationModules({
        roles,
        permissions,
        modulePermissions,
        isPrivileged,
      });
    }

    const success = await this.notificationsRepository.softDelete(
      id,
      userId,
      isAdmin,
      allowedModules,
    );

    if (!success) {
      this.logger.warn(
        `[SoftDelete] Anti-enumeration 404: id:${id} no encontrado para userId:${userId}`,
      );
      throw new NotFoundException('Notificación no encontrada');
    }

    this.logger.log(
      `[SoftDelete] Audit: userId:${userId} notificationId:${id} SOFT_DELETE`,
    );
  }
}
