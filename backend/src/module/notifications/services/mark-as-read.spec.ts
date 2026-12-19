import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';
import { NotificationEntity } from '../entities/notification.entity';

describe('PATCH /:id/read Endpoint & Idempotent Mark As Read Unit Tests', () => {
  let service: NotificationsService;
  let mockNotificationsRepository: jest.Mocked<
    Partial<NotificationsRepository>
  >;

  const userAId = '550e8400-e29b-41d4-a716-446655440001';
  const userBId = '550e8400-e29b-41d4-a716-446655440002';
  const notifAId = 'notif-uuid-a111-1111-111111111111';
  const notifBId = 'notif-uuid-b222-2222-222222222222';
  const notifDeletedId = 'notif-uuid-d333-3333-333333333333';

  const originalReadAt = new Date('2026-09-25T14:00:00.000Z');

  let db: Map<string, NotificationEntity>;

  beforeEach(async () => {
    db = new Map<string, NotificationEntity>([
      [
        notifAId,
        {
          id: notifAId,
          userId: userAId,
          module: 'ORDERS',
          type: 'ORDER_STATUS_CHANGED',
          title: 'Notificación A',
          message: 'Mensaje A',
          priority: NotificationPriority.MEDIUM,
          status: NotificationStatus.NEW,
          isRead: false,
          readAt: null,
          referenceId: 'ref-order-123',
          referenceType: 'Order',
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          user: {} as any,
        },
      ],
      [
        notifBId,
        {
          id: notifBId,
          userId: userBId,
          module: 'INVENTORY',
          type: 'STOCK_LOW',
          title: 'Notificación B',
          message: 'Mensaje B',
          priority: NotificationPriority.HIGH,
          status: NotificationStatus.NEW,
          isRead: false,
          readAt: null,
          referenceId: null,
          referenceType: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          user: {} as any,
        },
      ],
      [
        notifDeletedId,
        {
          id: notifDeletedId,
          userId: userAId,
          module: 'ORDERS',
          type: 'ORDER_STATUS_CHANGED',
          title: 'Notificación Eliminada',
          message: 'Eliminada',
          priority: NotificationPriority.LOW,
          status: NotificationStatus.NEW,
          isRead: false,
          readAt: null,
          referenceId: null,
          referenceType: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: new Date(),
          user: {} as any,
        },
      ],
    ]);

    mockNotificationsRepository = {
      findById: jest.fn(
        async (id: string, userId?: string, isAdmin?: boolean) => {
          const item = db.get(id);
          if (!item || item.deletedAt) return null;
          if (!isAdmin && userId && item.userId !== userId) return null;
          return item;
        },
      ),
      markAsRead: jest.fn(
        async (id: string, userId?: string, isAdmin?: boolean) => {
          const item = db.get(id);
          if (!item || item.deletedAt) return null;
          if (!isAdmin && userId && item.userId !== userId) return null;

          if (!item.isRead) {
            item.isRead = true;
            item.readAt = originalReadAt; // Timestamp de primera lectura
          }
          return item;
        },
      ),
      countUnread: jest.fn(async (userId: string) => {
        let count = 0;
        db.forEach((n) => {
          if (n.userId === userId && !n.isRead && !n.deletedAt) {
            count++;
          }
        });
        return count;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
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

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('1. Primera lectura exitosa: should mark unread notification as read and set readAt timestamp', async () => {
    const result = await service.markAsRead(notifAId, userAId);

    expect(result).toBeDefined();
    expect(result.id).toBe(notifAId);
    expect(result.isRead).toBe(true);
    expect(result.readAt).toEqual(originalReadAt);
    expect(result.referenceId).toBe('ref-order-123');
    expect(result.referenceType).toBe('Order');
  });

  it('2. Idempotencia: second identical call should keep isRead=true and preserve exact original readAt timestamp', async () => {
    // First mark
    const firstCall = await service.markAsRead(notifAId, userAId);
    const firstTimestamp = firstCall.readAt;

    // Second call (repeated)
    const secondCall = await service.markAsRead(notifAId, userAId);

    expect(secondCall.isRead).toBe(true);
    expect(secondCall.readAt).toEqual(firstTimestamp);
  });

  it('3. Conservación de status: marking as read must NOT alter status or apply soft delete', async () => {
    const notifBefore = db.get(notifAId)!;
    const initialStatus = notifBefore.status;

    const result = await service.markAsRead(notifAId, userAId);

    expect(result.status).toBe(initialStatus);
    expect(db.get(notifAId)!.deletedAt).toBeNull();
  });

  it('4. Anti-enumeración y Ownership: User A marking User B notification should throw 404 NotFoundException', async () => {
    await expect(service.markAsRead(notifBId, userAId)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('5. Exclusión de Soft-Deleted: marking soft-deleted notification should throw 404 NotFoundException', async () => {
    await expect(service.markAsRead(notifDeletedId, userAId)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('6. Impacto en Unread Count: count decreases by 1 on first mark, remains unchanged on repeated mark', async () => {
    const initialCount = (await service.getUnreadCount(userAId)).data
      .unreadCount;
    expect(initialCount).toBe(1);

    // First mark as read -> unread count becomes 0
    await service.markAsRead(notifAId, userAId);
    const countAfterFirst = (await service.getUnreadCount(userAId)).data
      .unreadCount;
    expect(countAfterFirst).toBe(0);

    // Second mark as read -> unread count stays 0 (idempotent)
    await service.markAsRead(notifAId, userAId);
    const countAfterSecond = (await service.getUnreadCount(userAId)).data
      .unreadCount;
    expect(countAfterSecond).toBe(0);
  });
});
