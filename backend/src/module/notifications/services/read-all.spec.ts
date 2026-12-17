import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';
import { NotificationEntity } from '../entities/notification.entity';

describe('Global Mark All As Read (PATCH /read-all) Unit Tests', () => {
  let service: NotificationsService;
  let mockNotificationsRepository: jest.Mocked<
    Partial<NotificationsRepository>
  >;

  const userAId = '550e8400-e29b-41d4-a716-446655440001';
  const userBId = '550e8400-e29b-41d4-a716-446655440002';

  let dbStore: Map<string, NotificationEntity>;

  beforeEach(async () => {
    dbStore = new Map<string, NotificationEntity>();

    mockNotificationsRepository = {
      markAllAsRead: jest.fn(async (userId: string) => {
        let count = 0;
        dbStore.forEach((item) => {
          if (item.userId === userId && !item.isRead && !item.deletedAt) {
            item.isRead = true;
            item.readAt = new Date();
            item.status = NotificationStatus.RESOLVED;
            count++;
          }
        });
        return count;
      }),
      countUnread: jest.fn(async (userId: string) => {
        let count = 0;
        dbStore.forEach((item) => {
          if (item.userId === userId && !item.isRead && !item.deletedAt) {
            count++;
          }
        });
        return count;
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

  describe('Subtarea 15: 0 Notificaciones Pendientes', () => {
    it('should return updatedCount: 0 and unreadCount: 0 when user has no pending notifications', async () => {
      const response = await service.markAllAsRead(userAId);

      expect(response).toBeDefined();
      expect(response.updatedCount).toBe(0);
      expect(response.unreadCount).toBe(0);
    });
  });

  describe('Subtarea 16: >100 Notificaciones No Leídas (Sin truncamiento)', () => {
    it('should update all 150 unread notifications without artificial truncation', async () => {
      const totalCount = 150;
      for (let i = 0; i < totalCount; i++) {
        const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
        dbStore.set(id, {
          id,
          userId: userAId,
          module: 'ORDERS',
          type: 'BULK_EVENT',
          title: `Notification ${i}`,
          message: 'Bulk message',
          priority: NotificationPriority.MEDIUM,
          status: NotificationStatus.NEW,
          isRead: false,
          readAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          user: {} as any,
        });
      }

      const response = await service.markAllAsRead(userAId);

      expect(response.updatedCount).toBe(150);
      expect(response.unreadCount).toBe(0);

      // Verify all 150 items were updated to isRead: true
      let unreadRemaining = 0;
      dbStore.forEach((item) => {
        if (item.userId === userAId && !item.isRead) unreadRemaining++;
      });
      expect(unreadRemaining).toBe(0);
    });
  });

  describe('Subtarea 17: Registros Mixtos (Leídos y No Leídos)', () => {
    it('should transition only unread items and preserve original readAt of already read items', async () => {
      const originalReadAt = new Date('2026-09-15T12:00:00.000Z');

      dbStore.set('unread-1', {
        id: 'unread-1',
        userId: userAId,
        module: 'ORDERS',
        type: 'ORDER_CREATED',
        title: 'Unread 1',
        message: 'Message 1',
        priority: NotificationPriority.HIGH,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
        user: {} as any,
      });

      dbStore.set('already-read-1', {
        id: 'already-read-1',
        userId: userAId,
        module: 'PAYMENTS',
        type: 'PAYMENT_RECEIVED',
        title: 'Already Read 1',
        message: 'Message 2',
        priority: NotificationPriority.LOW,
        status: NotificationStatus.RESOLVED,
        isRead: true,
        readAt: originalReadAt,
        createdAt: new Date('2026-09-15T10:00:00.000Z'),
        updatedAt: new Date('2026-09-15T12:00:00.000Z'),
        deletedAt: null,
        user: {} as any,
      });

      const response = await service.markAllAsRead(userAId);

      expect(response.updatedCount).toBe(1);
      expect(response.unreadCount).toBe(0);

      expect(dbStore.get('unread-1')!.isRead).toBe(true);
      expect(dbStore.get('unread-1')!.readAt).toBeDefined();

      expect(dbStore.get('already-read-1')!.isRead).toBe(true);
      expect(dbStore.get('already-read-1')!.readAt).toEqual(originalReadAt);
    });
  });

  describe('Subtarea 18: Exclusión de Registros Soft-Deleted', () => {
    it('should NOT mutate soft-deleted notifications (deleted_at IS NOT NULL)', async () => {
      dbStore.set('deleted-1', {
        id: 'deleted-1',
        userId: userAId,
        module: 'INVENTORY',
        type: 'STOCK_LOW',
        title: 'Deleted item',
        message: 'Deleted message',
        priority: NotificationPriority.MEDIUM,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: new Date('2026-09-20T10:00:00.000Z'),
        user: {} as any,
      });

      const response = await service.markAllAsRead(userAId);

      expect(response.updatedCount).toBe(0);
      expect(response.unreadCount).toBe(0);

      expect(dbStore.get('deleted-1')!.isRead).toBe(false);
      expect(dbStore.get('deleted-1')!.readAt).toBeNull();
    });
  });

  describe('Subtarea 19: Prueba de Aislamiento Multi-Tenant (Dos Usuarios)', () => {
    it('should update User A notifications without altering pending notifications of User B', async () => {
      dbStore.set('user-a-notif', {
        id: 'user-a-notif',
        userId: userAId,
        module: 'ORDERS',
        type: 'EVENT_A',
        title: 'User A Item',
        message: 'Message A',
        priority: NotificationPriority.MEDIUM,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
        user: {} as any,
      });

      dbStore.set('user-b-notif', {
        id: 'user-b-notif',
        userId: userBId,
        module: 'ORDERS',
        type: 'EVENT_B',
        title: 'User B Item',
        message: 'Message B',
        priority: NotificationPriority.MEDIUM,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
        user: {} as any,
      });

      const response = await service.markAllAsRead(userAId);

      expect(response.updatedCount).toBe(1);
      expect(response.unreadCount).toBe(0);

      expect(dbStore.get('user-a-notif')!.isRead).toBe(true);

      // Verify User B notification remains unread
      expect(dbStore.get('user-b-notif')!.isRead).toBe(false);
      expect(dbStore.get('user-b-notif')!.readAt).toBeNull();
    });
  });
});
