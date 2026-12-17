import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { MarkNotificationsAsReadDto } from '../dto/mark-notifications-as-read.dto';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';
import { NotificationEntity } from '../entities/notification.entity';

describe('Transactional Batch Mark As Read (PATCH /read) Unit Tests', () => {
  let service: NotificationsService;
  let mockNotificationsRepository: jest.Mocked<
    Partial<NotificationsRepository>
  >;

  const userAId = '550e8400-e29b-41d4-a716-446655440001';
  const userBId = '550e8400-e29b-41d4-a716-446655440002';

  const unreadId1 = '11111111-1111-4111-8111-111111111111';
  const unreadId2 = '22222222-2222-4222-8222-222222222222';
  const alreadyReadId = '33333333-3333-4333-8333-333333333333';
  const foreignUserId = '44444444-4444-4444-8444-444444444444';
  const nonExistentId = '99999999-9999-4999-8999-999999999999';

  let dbStore: Map<string, NotificationEntity>;

  beforeEach(async () => {
    dbStore = new Map<string, NotificationEntity>([
      [
        unreadId1,
        {
          id: unreadId1,
          userId: userAId,
          module: 'ORDERS',
          type: 'ORDER_CREATED',
          title: 'Unread 1',
          message: 'Message 1',
          priority: NotificationPriority.MEDIUM,
          status: NotificationStatus.NEW,
          isRead: false,
          readAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          user: {} as any,
        },
      ],
      [
        unreadId2,
        {
          id: unreadId2,
          userId: userAId,
          module: 'INVENTORY',
          type: 'STOCK_LOW',
          title: 'Unread 2',
          message: 'Message 2',
          priority: NotificationPriority.HIGH,
          status: NotificationStatus.NEW,
          isRead: false,
          readAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          user: {} as any,
        },
      ],
      [
        alreadyReadId,
        {
          id: alreadyReadId,
          userId: userAId,
          module: 'PAYMENTS',
          type: 'PAYMENT_RECEIVED',
          title: 'Already Read',
          message: 'Message 3',
          priority: NotificationPriority.LOW,
          status: NotificationStatus.RESOLVED,
          isRead: true,
          readAt: new Date('2026-09-20T10:00:00.000Z'),
          createdAt: new Date('2026-09-20T09:00:00.000Z'),
          updatedAt: new Date('2026-09-20T10:00:00.000Z'),
          user: {} as any,
        },
      ],
      [
        foreignUserId,
        {
          id: foreignUserId,
          userId: userBId, // Belongs to User B
          module: 'USERS',
          type: 'USER_UPDATED',
          title: 'User B Notification',
          message: 'Message B',
          priority: NotificationPriority.MEDIUM,
          status: NotificationStatus.NEW,
          isRead: false,
          readAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          user: {} as any,
        },
      ],
    ]);

    mockNotificationsRepository = {
      markBatchAsReadTransactional: jest.fn(
        async (userId: string, notificationIds: string[]) => {
          if (!notificationIds || notificationIds.length === 0) {
            return { requestedCount: 0, updatedCount: 0, alreadyReadCount: 0 };
          }

          // Simulate transaction execution
          const found: NotificationEntity[] = [];
          for (const id of notificationIds) {
            const entity = dbStore.get(id);
            if (entity && entity.userId === userId && !entity.deletedAt) {
              found.push(entity);
            }
          }

          // Strict ownership & existence check: all requested IDs must belong to user
          if (found.length !== notificationIds.length) {
            // ROLLBACK: No mutations happen
            throw new NotFoundException(
              'Una o más notificaciones del lote no fueron encontradas o no pertenecen al usuario',
            );
          }

          const unread = found.filter((item) => !item.isRead);
          const alreadyRead = found.filter((item) => item.isRead);

          // Atomic update on unread items
          for (const item of unread) {
            item.isRead = true;
            item.readAt = new Date();
            item.status = NotificationStatus.RESOLVED;
          }

          return {
            requestedCount: notificationIds.length,
            updatedCount: unread.length,
            alreadyReadCount: alreadyRead.length,
          };
        },
      ),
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

  describe('Subtarea 15: Pruebas unitarias de Lote (1 elemento, 100 elementos, mixto, >100)', () => {
    it('1. Lote de 1 elemento: marks 1 unread notification successfully', async () => {
      const dto: MarkNotificationsAsReadDto = { notificationIds: [unreadId1] };

      const result = await service.markBatchAsRead(userAId, dto);

      expect(result.requestedCount).toBe(1);
      expect(result.updatedCount).toBe(1);
      expect(result.alreadyReadCount).toBe(0);
      expect(dbStore.get(unreadId1)!.isRead).toBe(true);
    });

    it('2. Lote mixto (leídas + no leídas): computes requestedCount, updatedCount, alreadyReadCount correctly without overwriting readAt of already read', async () => {
      const originalReadAt = dbStore.get(alreadyReadId)!.readAt;
      const dto: MarkNotificationsAsReadDto = {
        notificationIds: [unreadId1, unreadId2, alreadyReadId],
      };

      const result = await service.markBatchAsRead(userAId, dto);

      expect(result.requestedCount).toBe(3);
      expect(result.updatedCount).toBe(2);
      expect(result.alreadyReadCount).toBe(1);

      expect(dbStore.get(unreadId1)!.isRead).toBe(true);
      expect(dbStore.get(unreadId2)!.isRead).toBe(true);
      expect(dbStore.get(alreadyReadId)!.isRead).toBe(true);
      // Ensure readAt of already read notification was NOT overwritten
      expect(dbStore.get(alreadyReadId)!.readAt).toEqual(originalReadAt);
    });

    it('3. Lote de 100 elementos: passes validation and processes 100 valid items', async () => {
      const batch100Ids: string[] = [];
      for (let i = 0; i < 100; i++) {
        // Generate valid mock UUIDs
        const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
        batch100Ids.push(id);
        dbStore.set(id, {
          id,
          userId: userAId,
          module: 'ORDERS',
          type: 'TEST_EVENT',
          title: `Item ${i}`,
          message: 'Batch item',
          priority: NotificationPriority.LOW,
          status: NotificationStatus.NEW,
          isRead: false,
          readAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          user: {} as any,
        });
      }

      const dto = plainToInstance(MarkNotificationsAsReadDto, {
        notificationIds: batch100Ids,
      });
      const errors = await validate(dto);
      expect(errors.length).toBe(0); // DTO validation passes for exactly 100 elements

      const result = await service.markBatchAsRead(userAId, dto);
      expect(result.requestedCount).toBe(100);
      expect(result.updatedCount).toBe(100);
      expect(result.alreadyReadCount).toBe(0);
    });

    it('4. Rechazo de lotes mayores a 100 elementos: DTO validation fails when array length > 100', async () => {
      const batch101Ids: string[] = [];
      for (let i = 0; i < 101; i++) {
        const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
        batch101Ids.push(id);
      }

      const dto = plainToInstance(MarkNotificationsAsReadDto, {
        notificationIds: batch101Ids,
      });
      const errors = await validate(dto);

      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'notificationIds')).toBe(true);
    });
  });

  describe('Subtarea 16: Prueba de Fallo Transaccional & Total Rollback', () => {
    it('1. Intercalar un ID ajeno (User B): throws 404 NotFoundException and performs total rollback (0 records mutated)', async () => {
      const dto: MarkNotificationsAsReadDto = {
        notificationIds: [unreadId1, foreignUserId],
      };

      await expect(service.markBatchAsRead(userAId, dto)).rejects.toThrow(
        NotFoundException,
      );

      // Verify TOTAL ROLLBACK: unreadId1 was NOT marked as read
      expect(dbStore.get(unreadId1)!.isRead).toBe(false);
      expect(dbStore.get(unreadId1)!.readAt).toBeNull();
      expect(dbStore.get(foreignUserId)!.isRead).toBe(false);
    });

    it('2. Intercalar un ID inexistente: throws 404 NotFoundException and performs total rollback (0 records mutated)', async () => {
      const dto: MarkNotificationsAsReadDto = {
        notificationIds: [unreadId1, unreadId2, nonExistentId],
      };

      await expect(service.markBatchAsRead(userAId, dto)).rejects.toThrow(
        NotFoundException,
      );

      // Verify TOTAL ROLLBACK: both valid items remain unread
      expect(dbStore.get(unreadId1)!.isRead).toBe(false);
      expect(dbStore.get(unreadId1)!.readAt).toBeNull();
      expect(dbStore.get(unreadId2)!.isRead).toBe(false);
      expect(dbStore.get(unreadId2)!.readAt).toBeNull();
    });

    it('3. Verificación post-rollback de unread count: count remains unchanged after transaction failure', async () => {
      const initialCount = (await service.getUnreadCount(userAId)).data
        .unreadCount;
      expect(initialCount).toBe(2);

      const dto: MarkNotificationsAsReadDto = {
        notificationIds: [unreadId1, nonExistentId],
      };

      await expect(service.markBatchAsRead(userAId, dto)).rejects.toThrow(
        NotFoundException,
      );

      const countAfterRollback = (await service.getUnreadCount(userAId)).data
        .unreadCount;
      expect(countAfterRollback).toBe(initialCount);
    });
  });
});
