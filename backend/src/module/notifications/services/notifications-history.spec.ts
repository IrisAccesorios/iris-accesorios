import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';
import { NotificationEntity } from '../entities/notification.entity';
import { GetNotificationsQueryDto } from '../dto/get-notifications-query.dto';

describe('GET /api/v1/notifications Panel History & Pagination Unit Tests', () => {
  let service: NotificationsService;
  let mockNotificationsRepository: jest.Mocked<
    Partial<NotificationsRepository>
  >;

  const userAId = '550e8400-e29b-41d4-a716-446655440001';
  const userBId = '550e8400-e29b-41d4-a716-446655440002';
  const emptyUserId = '550e8400-e29b-41d4-a716-446655440000';

  const dateNewest = new Date('2026-09-26T14:00:00.000Z');
  const dateOlder = new Date('2026-09-26T10:00:00.000Z');
  const dateOldest = new Date('2026-09-26T08:00:00.000Z');

  let dataset: NotificationEntity[];

  beforeEach(async () => {
    dataset = [
      // User A Notifications
      {
        id: 'notif-a1',
        userId: userAId,
        module: 'ORDERS',
        type: 'ORDER_CREATED',
        title: 'Pedido A1 (Nuevo)',
        message: 'Mensaje A1',
        priority: NotificationPriority.HIGH,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        referenceId: 'ref-1',
        referenceType: 'Order',
        createdAt: dateNewest,
        updatedAt: dateNewest,
        deletedAt: null,
        user: {} as any,
      },
      {
        id: 'notif-a2',
        userId: userAId,
        module: 'INVENTORY',
        type: 'STOCK_LOW',
        title: 'Stock A2 (Antiguo)',
        message: 'Mensaje A2',
        priority: NotificationPriority.MEDIUM,
        status: NotificationStatus.IN_REVIEW,
        isRead: true,
        readAt: dateOlder,
        referenceId: null,
        referenceType: null,
        createdAt: dateOlder,
        updatedAt: dateOlder,
        deletedAt: null,
        user: {} as any,
      },
      {
        id: 'notif-a3',
        userId: userAId,
        module: 'PAYMENTS',
        type: 'PAYMENT_RECEIVED',
        title: 'Pago A3 (El más antiguo)',
        message: 'Mensaje A3',
        priority: NotificationPriority.LOW,
        status: NotificationStatus.RESOLVED,
        isRead: false,
        readAt: null,
        referenceId: 'ref-3',
        referenceType: 'Payment',
        createdAt: dateOldest,
        updatedAt: dateOldest,
        deletedAt: null,
        user: {} as any,
      },
      {
        id: 'notif-a4-deleted',
        userId: userAId,
        module: 'ORDERS',
        type: 'ORDER_CANCELLED',
        title: 'Notificación Eliminada',
        message: 'Eliminado',
        priority: NotificationPriority.LOW,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        referenceId: null,
        referenceType: null,
        createdAt: dateNewest,
        updatedAt: dateNewest,
        deletedAt: new Date(), // Soft deleted
        user: {} as any,
      },
      // User B Notifications
      {
        id: 'notif-b1',
        userId: userBId,
        module: 'USERS',
        type: 'PROFILE_UPDATED',
        title: 'User B Notification',
        message: 'Mensaje B',
        priority: NotificationPriority.MEDIUM,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        referenceId: null,
        referenceType: null,
        createdAt: dateNewest,
        updatedAt: dateNewest,
        deletedAt: null,
        user: {} as any,
      },
    ];

    mockNotificationsRepository = {
      findAllPaginated: jest.fn<Promise<[NotificationEntity[], number]>, [any]>(
        async ({ userId, query, isAdmin }) => {
          let items = dataset.filter((n) => !n.deletedAt);

          if (!isAdmin && userId) {
            items = items.filter((n) => n.userId === userId);
          }

          if (query.module) {
            items = items.filter((n) => n.module === query.module);
          }

          if (typeof query.isRead === 'boolean') {
            items = items.filter((n) => n.isRead === query.isRead);
          }

          // Default sort by createdAt DESC
          const sortOrder = query.sortOrder || 'DESC';
          items.sort((a, b) => {
            const tA = a.createdAt.getTime();
            const tB = b.createdAt.getTime();
            return sortOrder === 'DESC' ? tB - tA : tA - tB;
          });

          const total = items.length;
          const page = query.page || 1;
          const limit = query.limit || 20;
          const paged = items.slice((page - 1) * limit, page * limit);

          return [paged, total];
        },
      ),

      countUnread: jest.fn(async (userId: string) => {
        return dataset.filter(
          (n) => n.userId === userId && !n.isRead && !n.deletedAt,
        ).length;
      }),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        {
          provide: NotificationsRepository,
          useValue: mockNotificationsRepository,
        },
        {
          provide: getRepositoryToken(User),
          useValue: { findOne: jest.fn(async () => ({ id: userAId })) },
        },
      ],
    }).compile();

    service = moduleRef.get<NotificationsService>(NotificationsService);
  });

  describe('GET /notifications - Listado con datos y Paginación', () => {
    it('1. Listado con datos: debe retornar items paginados con metadata (page, limit, total, totalPages) y unreadCount', async () => {
      const query = new GetNotificationsQueryDto();
      query.page = 1;
      query.limit = 20;

      const response = await service.findAll(userAId, query);

      expect(response).toBeDefined();
      expect(response.items.length).toBe(3);
      expect(response.unreadCount).toBe(2); // notif-a1, notif-a3 are unread
      expect(response.meta.total).toBe(3);
      expect(response.meta.page).toBe(1);
      expect(response.meta.limit).toBe(20);
      expect(response.meta.totalPages).toBe(1);
    });

    it('2. Orden predeterminado: debe ordenar por createdAt DESC (notificación más reciente primero)', async () => {
      const query = new GetNotificationsQueryDto();

      const response = await service.findAll(userAId, query);

      expect(response.items[0].id).toBe('notif-a1'); // 14:00
      expect(response.items[1].id).toBe('notif-a2'); // 10:00
      expect(response.items[2].id).toBe('notif-a3'); // 08:00
    });

    it('3. Serialización camelCase y preservación de atributos: verifica que id, module, priority, status, isRead estén presentes sin la propiedad selected', async () => {
      const query = new GetNotificationsQueryDto();

      const response = await service.findAll(userAId, query);
      const item = response.items[0];

      expect(item.id).toBeDefined();
      expect(item.module).toBe('ORDERS');
      expect(item.type).toBe('ORDER_CREATED');
      expect(item.title).toBe('Pedido A1 (Nuevo)');
      expect(item.message).toBe('Mensaje A1');
      expect(item.priority).toBe(NotificationPriority.HIGH);
      expect(item.status).toBe(NotificationStatus.NEW);
      expect(item.isRead).toBe(false);
      expect(item.readAt).toBeNull();
      expect((item as any).selected).toBeUndefined();
    });
  });

  describe('GET /notifications - Listado Vacío (HTTP 200 con items: [])', () => {
    it('debe responder 200 con items: [], total: 0 y unreadCount: 0 para un usuario sin notificaciones', async () => {
      const query = new GetNotificationsQueryDto();

      const response = await service.findAll(emptyUserId, query);

      expect(response.items).toEqual([]);
      expect(response.meta.total).toBe(0);
      expect(response.meta.totalPages).toBe(0);
      expect(response.unreadCount).toBe(0);
    });
  });

  describe('GET /notifications - Aislamiento de Ownership por Usuario', () => {
    it('User A solo debe recibir notificaciones pertenecientes a User A', async () => {
      const query = new GetNotificationsQueryDto();

      const response = await service.findAll(userAId, query);

      const hasUserBNotif = response.items.some((n) => n.userId === userBId);
      expect(hasUserBNotif).toBe(false);
    });
  });

  describe('GET /notifications - Exclusión de Registros Soft-Deleted', () => {
    it('debe excluir registros donde deleted_at IS NOT NULL', async () => {
      const query = new GetNotificationsQueryDto();

      const response = await service.findAll(userAId, query);

      const hasDeletedNotif = response.items.some(
        (n) => n.id === 'notif-a4-deleted',
      );
      expect(hasDeletedNotif).toBe(false);
    });
  });
});
