import { Test, TestingModule } from '@nestjs/testing';
import { NotificationsService } from '../services/notifications.service';
import { NotificationKpiService } from '../services/notification-kpi.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { ORDERS_QUERY_PORT } from '../interfaces/orders-query.port';
import { INVENTORY_QUERY_PORT } from '../interfaces/inventory-query.port';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';
import { NotificationEntity } from '../entities/notification.entity';

describe('Notifications Module Integral E2E Smoke Test', () => {
  let service: NotificationsService;
  let kpiService: NotificationKpiService;
  let inMemoryDb: Map<string, any>;

  const userId = 'b0a11223-3445-5667-7889-99aabbccdd00';
  const orderUuid = 'c3017a9c-6659-4d5c-8a19-14a008c2a4f0';

  beforeEach(async () => {
    inMemoryDb = new Map();

    const mockRepository: Partial<NotificationsRepository> = {
      createNotification: jest.fn(async (data: any) => {
        const id = `notif-${inMemoryDb.size + 1}`;
        const entity = {
          id,
          ...data,
          isRead: false,
          readAt: null,
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        inMemoryDb.set(id, entity);
        return entity;
      }),

      findAllPaginated: jest.fn(async ({ query }: any) => {
        const active = Array.from(inMemoryDb.values()).filter(
          (n) => n.deletedAt === null,
        );
        let items = active;
        if (query?.isRead !== undefined) {
          items = items.filter((n) => n.isRead === query.isRead);
        }
        return [items, items.length] as [NotificationEntity[], number];
      }),

      findById: jest.fn(async (id: string) => {
        const item = inMemoryDb.get(id);
        if (!item || item.deletedAt !== null) return null;
        return item;
      }),

      countUnread: jest.fn(async () => {
        return Array.from(inMemoryDb.values()).filter(
          (n) => !n.isRead && n.deletedAt === null,
        ).length;
      }),

      markAsRead: jest.fn(async (id: string) => {
        const item = inMemoryDb.get(id);
        if (!item || item.deletedAt !== null) return null;
        item.isRead = true;
        item.readAt = new Date();
        item.status = NotificationStatus.RESOLVED;
        return item;
      }),

      markBatchAsReadTransactional: jest.fn(async (_, ids: string[]) => {
        let updatedCount = 0;
        for (const id of ids) {
          const item = inMemoryDb.get(id);
          if (item && !item.isRead && item.deletedAt === null) {
            item.isRead = true;
            item.readAt = new Date();
            item.status = NotificationStatus.RESOLVED;
            updatedCount++;
          }
        }
        return {
          requestedCount: ids.length,
          updatedCount,
          alreadyReadCount: ids.length - updatedCount,
        };
      }),

      markAllAsRead: jest.fn(async () => {
        let updatedCount = 0;
        for (const item of inMemoryDb.values()) {
          if (!item.isRead && item.deletedAt === null) {
            item.isRead = true;
            item.readAt = new Date();
            item.status = NotificationStatus.RESOLVED;
            updatedCount++;
          }
        }
        return updatedCount;
      }),

      softDelete: jest.fn(async (id: string) => {
        const item = inMemoryDb.get(id);
        if (!item || item.deletedAt !== null) return false;
        item.deletedAt = new Date();
        return true;
      }),
    };

    const mockUserRepository = {
      findOne: jest.fn(async () => ({
        id: userId,
        email: 'smoke@example.com',
      })),
    };

    const mockOrdersPort = {
      countPendingOrders: jest.fn(async () => 14),
    };

    const mockInventoryPort = {
      countOutOfStockProducts: jest.fn(async () => 3),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        NotificationKpiService,
        {
          provide: NotificationsRepository,
          useValue: mockRepository,
        },
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
        {
          provide: ORDERS_QUERY_PORT,
          useValue: mockOrdersPort,
        },
        {
          provide: INVENTORY_QUERY_PORT,
          useValue: mockInventoryPort,
        },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
    kpiService = module.get<NotificationKpiService>(NotificationKpiService);
  });

  it('Subtask 20: Complete Smoke Test Flow (Crear -> Contar -> Unread -> Marcar -> KPIs -> Soft Delete -> Exclusión)', async () => {
    // 1. Crear notificación
    const created1 = await service.publish({
      userId,
      module: 'ORDERS',
      type: 'ORDER_PENDING_CONFIRMATION',
      title: 'Orden Creada',
      message: 'Pendiente de pago',
      priority: NotificationPriority.HIGH,
      referenceId: orderUuid,
      referenceType: 'ORDER',
    });
    expect(created1.id).toBe('notif-1');

    // 2. Contar unread
    let unreadRes = await service.getUnreadCount(userId);
    expect(unreadRes.count).toBe(1);

    // 3. Listar unread
    const unreadList = await service.findUnread(userId, {
      page: 1,
      limit: 5,
    } as any);
    expect(unreadList.items).toHaveLength(1);

    // 4. Marcar individual como leída
    await service.markAsRead('notif-1', userId);
    unreadRes = await service.getUnreadCount(userId);
    expect(unreadRes.count).toBe(0);

    // 5. Crear múltiples pendientes
    await service.publish({
      userId,
      module: 'INVENTORY',
      type: 'INVENTORY_OUT_OF_STOCK',
      title: 'Agotado',
      message: 'Producto 1 sin stock',
      priority: NotificationPriority.HIGH,
    });

    await service.publish({
      userId,
      module: 'CUSTOMERS',
      type: 'CUSTOMER_REGISTERED',
      title: 'Bienvenido',
      message: 'Cliente registrado',
      priority: NotificationPriority.LOW,
    });

    unreadRes = await service.getUnreadCount(userId);
    expect(unreadRes.count).toBe(2);

    // 6. Marcar todas como leídas (read-all)
    const readAllRes = await service.markAllAsRead(userId);
    expect(readAllRes.updatedCount).toBe(2);
    expect(readAllRes.unreadCount).toBe(0);

    // 7. Consultar ambos KPIs
    const pendingOrdersKpi = await kpiService.getPendingOrdersCount();
    expect(pendingOrdersKpi).toEqual({ count: 14 });

    const outOfStockKpi = await kpiService.getOutOfStockProductsCount();
    expect(outOfStockKpi).toEqual({ count: 3 });

    // 8. Soft Delete y verificar exclusión
    await service.softDelete('notif-1', userId);
    const historyList = await service.findAll(userId, {
      page: 1,
      limit: 10,
    } as any);
    expect(historyList.items).toHaveLength(2); // notif-1 excluded
  });
});
