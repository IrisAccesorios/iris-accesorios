import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';
import { NotificationEntity } from '../entities/notification.entity';

describe('Unread Count Endpoint & Service Unit Tests', () => {
  let service: NotificationsService;
  let mockNotificationsRepository: jest.Mocked<
    Partial<NotificationsRepository>
  >;

  const userAId = '550e8400-e29b-41d4-a716-446655440001';
  const userBId = '550e8400-e29b-41d4-a716-446655440002';
  const emptyUserId = '550e8400-e29b-41d4-a716-446655440000';

  // In-memory mock DB state
  let dbNotifications: Array<Partial<NotificationEntity>>;

  beforeEach(async () => {
    dbNotifications = [
      // User A: 2 unread, 1 read, 1 soft-deleted unread
      {
        id: 'notif-a1',
        userId: userAId,
        isRead: false,
        readAt: null,
        deletedAt: null,
        status: NotificationStatus.NEW,
      },
      {
        id: 'notif-a2',
        userId: userAId,
        isRead: false,
        readAt: null,
        deletedAt: null,
        status: NotificationStatus.NEW,
      },
      {
        id: 'notif-a3',
        userId: userAId,
        isRead: true,
        readAt: new Date(),
        deletedAt: null,
        status: NotificationStatus.RESOLVED,
      },
      {
        id: 'notif-a4-deleted',
        userId: userAId,
        isRead: false,
        readAt: null,
        deletedAt: new Date(), // Soft deleted
        status: NotificationStatus.NEW,
      },
      // User B: 3 unread
      {
        id: 'notif-b1',
        userId: userBId,
        isRead: false,
        readAt: null,
        deletedAt: null,
        status: NotificationStatus.NEW,
      },
      {
        id: 'notif-b2',
        userId: userBId,
        isRead: false,
        readAt: null,
        deletedAt: null,
        status: NotificationStatus.NEW,
      },
      {
        id: 'notif-b3',
        userId: userBId,
        isRead: false,
        readAt: null,
        deletedAt: null,
        status: NotificationStatus.NEW,
      },
    ];

    mockNotificationsRepository = {
      countUnread: jest.fn(async (userId: string) => {
        return dbNotifications.filter(
          (n) => n.userId === userId && !n.isRead && !n.deletedAt,
        ).length;
      }),
      findById: jest.fn(async (id: string, userId?: string) => {
        const notif = dbNotifications.find(
          (n) =>
            n.id === id && (!userId || n.userId === userId) && !n.deletedAt,
        );
        return (notif as NotificationEntity) || null;
      }),
      markAsRead: jest.fn(async (id: string, userId?: string) => {
        const notif = dbNotifications.find(
          (n) =>
            n.id === id && (!userId || n.userId === userId) && !n.deletedAt,
        );
        if (!notif) return null;
        if (!notif.isRead) {
          notif.isRead = true;
          notif.readAt = new Date();
          notif.status = NotificationStatus.RESOLVED;
        }
        return notif as NotificationEntity;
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
          useValue: {
            findOne: jest.fn(async () => ({ id: userAId })),
          },
        },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('1. Base vacía: should return count: 0 for a user with no notifications', async () => {
    const res = await service.getUnreadCount(emptyUserId);
    expect(res.data.unreadCount).toBe(0);
    expect(res.data.count).toBe(0);
  });

  it('2. Combinación de leídas y no leídas: should count only unread notifications (ignoring read ones)', async () => {
    const res = await service.getUnreadCount(userAId);
    expect(res.data.unreadCount).toBe(2);
  });

  it('3. Soft delete ignorados: should exclude soft-deleted notifications from count', async () => {
    // User A has 2 unread + 1 soft-deleted unread. Count should strictly equal 2.
    const res = await service.getUnreadCount(userAId);
    expect(res.data.unreadCount).toBe(2);
  });

  it('4. Prueba de aislamiento entre usuarios: User A count must never include User B unread notifications', async () => {
    const resA = await service.getUnreadCount(userAId);
    const resB = await service.getUnreadCount(userBId);

    expect(resA.data.unreadCount).toBe(2);
    expect(resB.data.unreadCount).toBe(3);
  });

  it('5. Prueba de idempotencia: marking an already-read notification as read again does not alter count', async () => {
    // Initial count for User A is 2
    const countBefore = (await service.getUnreadCount(userAId)).data
      .unreadCount;
    expect(countBefore).toBe(2);

    // Mark notif-a1 as read -> unread count drops to 1
    await service.markAsRead('notif-a1', userAId);
    const countAfterFirstMark = (await service.getUnreadCount(userAId)).data
      .unreadCount;
    expect(countAfterFirstMark).toBe(1);

    // Mark notif-a1 as read SECOND time (idempotent) -> count stays 1
    await service.markAsRead('notif-a1', userAId);
    const countAfterSecondMark = (await service.getUnreadCount(userAId)).data
      .unreadCount;
    expect(countAfterSecondMark).toBe(1);
  });
});
