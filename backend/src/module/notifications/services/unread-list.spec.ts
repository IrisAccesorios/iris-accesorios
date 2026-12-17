import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';
import { NotificationEntity } from '../entities/notification.entity';

describe('GET /unread Endpoint & Service Unit Tests', () => {
  let service: NotificationsService;
  let mockNotificationsRepository: jest.Mocked<
    Partial<NotificationsRepository>
  >;

  const userAId = '550e8400-e29b-41d4-a716-446655440001';
  const userBId = '550e8400-e29b-41d4-a716-446655440002';
  const emptyUserId = '550e8400-e29b-41d4-a716-446655440000';

  const dateNow = new Date('2026-09-25T12:00:00.000Z');
  const dateOlder = new Date('2026-09-25T10:00:00.000Z');
  const dateOldest = new Date('2026-09-25T08:00:00.000Z');

  // In-memory dataset
  let dataset: NotificationEntity[];

  beforeEach(async () => {
    dataset = [
      // User A Notifications (7 total: 5 unread, 1 read, 1 soft deleted)
      {
        id: 'notif-a1',
        userId: userAId,
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'Notif A1 (Oldest)',
        message: 'A1',
        priority: NotificationPriority.LOW,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        referenceId: null,
        referenceType: null,
        createdAt: dateOldest,
        updatedAt: dateOldest,
        user: {} as any,
      },
      {
        id: 'notif-a2',
        userId: userAId,
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'Notif A2 (Older)',
        message: 'A2',
        priority: NotificationPriority.MEDIUM,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        referenceId: null,
        referenceType: null,
        createdAt: dateOlder,
        updatedAt: dateOlder,
        user: {} as any,
      },
      {
        id: 'notif-a3',
        userId: userAId,
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'Notif A3 (Newest)',
        message: 'A3',
        priority: NotificationPriority.HIGH,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        referenceId: null,
        referenceType: null,
        createdAt: dateNow,
        updatedAt: dateNow,
        user: {} as any,
      },
      {
        id: 'notif-a4',
        userId: userAId,
        module: 'INVENTORY',
        type: 'STOCK_LOW',
        title: 'Notif A4',
        message: 'A4',
        priority: NotificationPriority.HIGH,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        referenceId: null,
        referenceType: null,
        createdAt: new Date('2026-09-25T11:00:00.000Z'),
        updatedAt: new Date('2026-09-25T11:00:00.000Z'),
        user: {} as any,
      },
      {
        id: 'notif-a5',
        userId: userAId,
        module: 'CUSTOMERS',
        type: 'WELCOME',
        title: 'Notif A5',
        message: 'A5',
        priority: NotificationPriority.LOW,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        referenceId: null,
        referenceType: null,
        createdAt: new Date('2026-09-25T09:00:00.000Z'),
        updatedAt: new Date('2026-09-25T09:00:00.000Z'),
        user: {} as any,
      },
      {
        id: 'notif-a6-read',
        userId: userAId,
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'Notif A6 Read',
        message: 'Read',
        priority: NotificationPriority.MEDIUM,
        status: NotificationStatus.RESOLVED,
        isRead: true, // READ
        readAt: new Date(),
        referenceId: null,
        referenceType: null,
        createdAt: new Date('2026-09-25T11:30:00.000Z'),
        updatedAt: new Date(),
        user: {} as any,
      },
      {
        id: 'notif-a7-deleted',
        userId: userAId,
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'Notif A7 Deleted',
        message: 'Deleted',
        priority: NotificationPriority.MEDIUM,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        referenceId: null,
        referenceType: null,
        createdAt: new Date('2026-09-25T11:45:00.000Z'),
        updatedAt: new Date(),
        deletedAt: new Date(), // DELETED
        user: {} as any,
      },
      // User B Notifications (2 unread)
      {
        id: 'notif-b1',
        userId: userBId,
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'User B Notif',
        message: 'B1',
        priority: NotificationPriority.HIGH,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        referenceId: null,
        referenceType: null,
        createdAt: dateNow,
        updatedAt: dateNow,
        user: {} as any,
      },
    ];

    mockNotificationsRepository = {
      findAllPaginated: jest.fn<Promise<[NotificationEntity[], number]>, [any]>(
        async ({ userId, query }) => {
          let filtered = dataset.filter((n) => !n.deletedAt);

          if (userId) {
            filtered = filtered.filter((n) => n.userId === userId);
          }

          if (typeof query.isRead === 'boolean') {
            filtered = filtered.filter((n) => n.isRead === query.isRead);
          }

          const sortOrder = query.sortOrder === 'ASC' ? 1 : -1;
          filtered.sort(
            (a, b) =>
              (a.createdAt.getTime() - b.createdAt.getTime()) * sortOrder,
          );

          const page = query.page || 1;
          const limit = query.limit || 5;
          const total = filtered.length;
          const paginated = filtered.slice((page - 1) * limit, page * limit);

          return [paginated, total];
        },
      ),
      countUnread: jest.fn(async (userId: string) => {
        return dataset.filter(
          (n) => n.userId === userId && !n.isRead && !n.deletedAt,
        ).length;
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

  it('1. Temporal Descending Order: should return unread notifications sorted by createdAt DESC', async () => {
    const res = await service.findUnread(userAId, {
      page: 1,
      limit: 10,
      sortBy: 'createdAt',
      sortOrder: 'DESC',
    } as any);

    expect(res.items.length).toBe(5);
    expect(res.items[0].id).toBe('notif-a3'); // Newest (12:00)
    expect(res.items[4].id).toBe('notif-a1'); // Oldest (08:00)
  });

  it('2. Exact Limit Enforcement: should respect limit parameter (e.g. limit=3 returns max 3 items)', async () => {
    const res = await service.findUnread(userAId, {
      page: 1,
      limit: 3,
      sortBy: 'createdAt',
      sortOrder: 'DESC',
    } as any);

    expect(res.items.length).toBe(3);
    expect(res.meta.totalItems).toBe(5);
    expect(res.meta.itemsPerPage).toBe(3);
    expect(res.meta.totalPages).toBe(2);
  });

  it('3. Exclusion of Read Notifications: should exclude all records with isRead=true', async () => {
    const res = await service.findUnread(userAId, {
      page: 1,
      limit: 10,
    } as any);
    const containsRead = res.items.some((n) => n.id === 'notif-a6-read');
    expect(containsRead).toBe(false);
  });

  it('4. Soft Delete Exclusion: should exclude all records with deletedAt NOT NULL', async () => {
    const res = await service.findUnread(userAId, {
      page: 1,
      limit: 10,
    } as any);
    const containsDeleted = res.items.some((n) => n.id === 'notif-a7-deleted');
    expect(containsDeleted).toBe(false);
  });

  it('5. Multi-Tenant User Isolation: User A should receive 0 notifications belonging to User B', async () => {
    const resA = await service.findUnread(userAId, {
      page: 1,
      limit: 10,
    } as any);
    const containsUserBNotif = resA.items.some((n) => n.userId === userBId);
    expect(containsUserBNotif).toBe(false);
  });

  it('6. Empty List: should return 200 OK with empty items array and total 0 for user with no unread notifications', async () => {
    const res = await service.findUnread(emptyUserId, {
      page: 1,
      limit: 5,
    } as any);

    expect(res.items).toEqual([]);
    expect(res.meta.totalItems).toBe(0);
    expect(res.meta.itemCount).toBe(0);
    expect(res.meta.totalPages).toBe(0);
  });
});
