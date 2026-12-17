import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, EntityManager, Brackets } from 'typeorm';
import { NotificationEntity } from '../entities/notification.entity';
import { GetNotificationsQueryDto } from '../dto/get-notifications-query.dto';
import { NotificationStatus } from '../enums/notification-status.enum';

@Injectable()
export class NotificationsRepository {
  constructor(
    @InjectRepository(NotificationEntity)
    private readonly repository: Repository<NotificationEntity>,
  ) {}

  async createNotification(
    data: Partial<NotificationEntity>,
    entityManager?: EntityManager,
  ): Promise<NotificationEntity> {
    const repo = entityManager
      ? entityManager.getRepository(NotificationEntity)
      : this.repository;
    if (data.idempotencyKey) {
      await repo
        .createQueryBuilder()
        .insert()
        .into(NotificationEntity)
        .values(data)
        .orIgnore()
        .execute();
      const existing = await repo.findOne({
        where: { userId: data.userId, idempotencyKey: data.idempotencyKey },
      });
      if (!existing) {
        throw new Error('No fue posible recuperar la notificación idempotente');
      }
      return existing;
    }
    const notification = repo.create(data);
    return await repo.save(notification);
  }

  async findAllPaginated(params: {
    userId?: string;
    query: GetNotificationsQueryDto;
    isAdmin?: boolean;
    allowedModules?: string[] | null;
  }): Promise<[NotificationEntity[], number]> {
    const { userId, query, isAdmin, allowedModules } = params;
    const {
      page = 1,
      limit = 20,
      search,
      module,
      priority,
      status,
      isRead,
      sortBy,
      sortOrder,
    } = query;

    const validatedPage = Math.max(1, page);
    const validatedLimit = Math.min(100, Math.max(1, limit));

    const qb = this.repository.createQueryBuilder('n');

    if (userId) {
      qb.where('n.user_id = :userId', { userId });
      qb.andWhere('n.deleted_at IS NULL');
    } else {
      qb.where('n.deleted_at IS NULL');
    }

    if (!isAdmin && allowedModules !== undefined && allowedModules !== null) {
      if (allowedModules.length === 0) {
        qb.andWhere('1 = 0');
      } else {
        if (module) {
          const reqModule = module.trim().toUpperCase();
          if (!allowedModules.includes(reqModule)) {
            qb.andWhere('1 = 0');
          } else {
            qb.andWhere('n.module = :module', { module: reqModule });
          }
        } else {
          qb.andWhere('n.module IN (:...allowedModules)', { allowedModules });
        }
      }
    } else {
      if (module) {
        qb.andWhere('n.module = :module', {
          module: module.trim().toUpperCase(),
        });
      }
    }

    if (priority) {
      qb.andWhere('n.priority = :priority', { priority });
    }

    if (status) {
      qb.andWhere('n.status = :status', { status });
    }

    if (typeof isRead === 'boolean') {
      qb.andWhere('n.is_read = :isRead', { isRead });
    }

    if (search && search.trim().length > 0) {
      const trimmedSearch = search.trim().slice(0, 100);
      const searchPattern = `%${trimmedSearch}%`;
      qb.andWhere(
        new Brackets((qbSearch) => {
          qbSearch
            .where('LOWER(n.title) LIKE LOWER(:searchPattern)', {
              searchPattern,
            })
            .orWhere('LOWER(n.message) LIKE LOWER(:searchPattern)', {
              searchPattern,
            });
        }),
      );
    }

    const sortColumnMap: Record<string, string> = {
      createdAt: 'n.created_at',
      priority: 'n.priority',
      status: 'n.status',
      module: 'n.module',
    };

    const sortCol = sortColumnMap[sortBy] || 'n.created_at';
    const validatedSortOrder = sortOrder === 'ASC' ? 'ASC' : 'DESC';
    qb.orderBy(sortCol, validatedSortOrder);

    qb.skip((validatedPage - 1) * validatedLimit);
    qb.take(validatedLimit);

    return await qb.getManyAndCount();
  }

  async findById(
    id: string,
    userId?: string,
    isAdmin?: boolean,
    allowedModules?: string[] | null,
  ): Promise<NotificationEntity | null> {
    const qb = this.repository.createQueryBuilder('n');
    qb.where('n.id = :id', { id });
    qb.andWhere('n.deleted_at IS NULL');

    if (userId && !isAdmin) {
      qb.andWhere('n.user_id = :userId', { userId });
    }

    if (!isAdmin && allowedModules !== undefined && allowedModules !== null) {
      if (allowedModules.length === 0) {
        qb.andWhere('1 = 0');
      } else {
        qb.andWhere('n.module IN (:...allowedModules)', { allowedModules });
      }
    }

    return await qb.getOne();
  }

  async countUnread(
    userId: string,
    allowedModules?: string[] | null,
  ): Promise<number> {
    if (allowedModules !== undefined && allowedModules !== null) {
      if (allowedModules.length === 0) {
        return 0;
      }
      return await this.repository
        .createQueryBuilder('n')
        .where('n.user_id = :userId', { userId })
        .andWhere('n.is_read = false')
        .andWhere('n.deleted_at IS NULL')
        .andWhere('n.module IN (:...allowedModules)', { allowedModules })
        .getCount();
    }

    return await this.repository.count({
      where: {
        userId,
        isRead: false,
        deletedAt: IsNull(),
      },
    });
  }

  async markAsRead(
    id: string,
    userId?: string,
    isAdmin?: boolean,
    allowedModules?: string[] | null,
  ): Promise<NotificationEntity | null> {
    const notification = await this.findById(
      id,
      userId,
      isAdmin,
      allowedModules,
    );
    if (!notification) {
      return null;
    }

    if (!notification.isRead) {
      notification.isRead = true;
      notification.readAt = new Date();
      notification.status = NotificationStatus.RESOLVED;
      return await this.repository.save(notification);
    }

    return notification;
  }

  async markBatchAsReadTransactional(
    userId: string,
    notificationIds: string[],
    entityManager?: EntityManager,
    allowedModules?: string[] | null,
    isAdmin?: boolean,
  ): Promise<{
    requestedCount: number;
    updatedCount: number;
    alreadyReadCount: number;
  }> {
    if (!notificationIds || notificationIds.length === 0) {
      return { requestedCount: 0, updatedCount: 0, alreadyReadCount: 0 };
    }

    const runner = async (em: EntityManager) => {
      const qb = em
        .createQueryBuilder(NotificationEntity, 'n')
        .where('n.id IN (:...notificationIds)', { notificationIds })
        .andWhere('n.user_id = :userId', { userId })
        .andWhere('n.deleted_at IS NULL');

      if (!isAdmin && allowedModules !== undefined && allowedModules !== null) {
        if (allowedModules.length === 0) {
          qb.andWhere('1 = 0');
        } else {
          qb.andWhere('n.module IN (:...allowedModules)', { allowedModules });
        }
      }

      const existing = await qb.getMany();

      if (existing.length !== notificationIds.length) {
        throw new NotFoundException(
          'Una o más notificaciones del lote no fueron encontradas o no pertenecen al usuario',
        );
      }

      const unreadEntities = existing.filter((item) => !item.isRead);
      const unreadIds = unreadEntities.map((item) => item.id);

      const requestedCount = notificationIds.length;
      const updatedCount = unreadIds.length;
      const alreadyReadCount = requestedCount - updatedCount;

      if (unreadIds.length > 0) {
        const updateQb = em
          .createQueryBuilder()
          .update(NotificationEntity)
          .set({
            isRead: true,
            readAt: new Date(),
            status: NotificationStatus.RESOLVED,
          })
          .where('id IN (:...unreadIds)', { unreadIds })
          .andWhere('user_id = :userId', { userId })
          .andWhere('is_read = false')
          .andWhere('deleted_at IS NULL');

        if (
          !isAdmin &&
          allowedModules !== undefined &&
          allowedModules !== null
        ) {
          if (allowedModules.length === 0) {
            updateQb.andWhere('1 = 0');
          } else {
            updateQb.andWhere('module IN (:...allowedModules)', {
              allowedModules,
            });
          }
        }

        await updateQb.execute();
      }

      return {
        requestedCount,
        updatedCount,
        alreadyReadCount,
      };
    };

    if (entityManager) {
      return await runner(entityManager);
    }

    return await this.repository.manager.transaction(async (em) => {
      return await runner(em);
    });
  }

  async markBatchAsRead(
    userId: string,
    notificationIds: string[],
    allowedModules?: string[] | null,
    isAdmin?: boolean,
  ): Promise<number> {
    const res = await this.markBatchAsReadTransactional(
      userId,
      notificationIds,
      undefined,
      allowedModules,
      isAdmin,
    );
    return res.updatedCount;
  }

  async markAllAsRead(
    userId: string,
    entityManager?: EntityManager,
    allowedModules?: string[] | null,
    isAdmin?: boolean,
  ): Promise<number> {
    const repo = entityManager
      ? entityManager.getRepository(NotificationEntity)
      : this.repository;

    if (
      !isAdmin &&
      allowedModules !== undefined &&
      allowedModules !== null &&
      allowedModules.length === 0
    ) {
      return 0;
    }

    const qb = repo
      .createQueryBuilder()
      .update(NotificationEntity)
      .set({
        isRead: true,
        readAt: new Date(),
        status: NotificationStatus.RESOLVED,
      })
      .where('user_id = :userId', { userId })
      .andWhere('is_read = false')
      .andWhere('deleted_at IS NULL');

    if (
      !isAdmin &&
      allowedModules !== undefined &&
      allowedModules !== null &&
      allowedModules.length > 0
    ) {
      qb.andWhere('module IN (:...allowedModules)', { allowedModules });
    }

    const result = await qb.execute();
    return result.affected || 0;
  }

  async softDelete(
    id: string,
    userId?: string,
    isAdmin?: boolean,
    allowedModules?: string[] | null,
  ): Promise<boolean> {
    const notification = await this.findById(
      id,
      userId,
      isAdmin,
      allowedModules,
    );
    if (!notification) {
      return false;
    }

    const result = await this.repository.softDelete({ id: notification.id });
    return (result.affected || 0) > 0;
  }
}
