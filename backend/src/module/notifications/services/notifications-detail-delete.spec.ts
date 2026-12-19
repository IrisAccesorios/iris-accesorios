import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';
import { NotificationEntity } from '../entities/notification.entity';

describe('GET /:id Detail & DELETE /:id Soft Delete Unit Tests', () => {
  let service: NotificationsService;
  let mockNotificationsRepository: jest.Mocked<
    Partial<NotificationsRepository>
  >;

  const userAId = '550e8400-e29b-41d4-a716-446655440001';
  const userBId = '550e8400-e29b-41d4-a716-446655440002';

  const notifA1Id = '11111111-1111-4111-8111-111111111111';
  const notifB1Id = '22222222-2222-4222-8222-222222222222';
  const nonExistentId = '99999999-9999-4999-8999-999999999999';

  let dbStore: Map<string, NotificationEntity>;

  beforeEach(async () => {
    dbStore = new Map<string, NotificationEntity>([
      [
        notifA1Id,
        {
          id: notifA1Id,
          userId: userAId,
          module: 'ORDERS',
          type: 'ORDER_CREATED',
          title: 'Notificación A1',
          message: 'Mensaje A1',
          priority: NotificationPriority.HIGH,
          status: NotificationStatus.NEW,
          isRead: false,
          readAt: null,
          referenceId: 'ref-order-99',
          referenceType: 'Order',
          createdAt: new Date('2026-09-26T10:00:00.000Z'),
          updatedAt: new Date('2026-09-26T10:00:00.000Z'),
          deletedAt: null,
          user: {} as any,
        },
      ],
      [
        notifB1Id,
        {
          id: notifB1Id,
          userId: userBId,
          module: 'INVENTORY',
          type: 'STOCK_LOW',
          title: 'Notificación B1',
          message: 'Mensaje B1',
          priority: NotificationPriority.MEDIUM,
          status: NotificationStatus.IN_REVIEW,
          isRead: false,
          readAt: null,
          referenceId: null,
          referenceType: null,
          createdAt: new Date('2026-09-26T11:00:00.000Z'),
          updatedAt: new Date('2026-09-26T11:00:00.000Z'),
          deletedAt: null,
          user: {} as any,
        },
      ],
    ]);

    mockNotificationsRepository = {
      findById: jest.fn(
        async (id: string, userId?: string, isAdmin?: boolean) => {
          const item = dbStore.get(id);
          if (!item || item.deletedAt) return null;
          if (!isAdmin && userId && item.userId !== userId) return null;
          return item;
        },
      ),

      softDelete: jest.fn(
        async (id: string, userId?: string, isAdmin?: boolean) => {
          const item = dbStore.get(id);
          if (!item || item.deletedAt) return false;
          if (!isAdmin && userId && item.userId !== userId) return false;

          // Perform Soft Delete setting deletedAt without purging row physically or altering isRead/readAt
          item.deletedAt = new Date();
          return true;
        },
      ),

      findAllPaginated: jest.fn<Promise<[NotificationEntity[], number]>, [any]>(
        async ({ userId }) => {
          const active = Array.from(dbStore.values()).filter(
            (n) => n.userId === userId && !n.deletedAt,
          );
          return [active, active.length];
        },
      ),

      countUnread: jest.fn(async (userId: string) => {
        return Array.from(dbStore.values()).filter(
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

  describe('Subtarea 15: GET /:id - Detalle Sanitizado & Anti-Enumeración IDOR', () => {
    it('1. Lectura exitosa de recurso propio: debe retornar DTO en camelCase con referenceId y referenceType', async () => {
      const detail = await service.findOne(notifA1Id, userAId);

      expect(detail).toBeDefined();
      expect(detail.id).toBe(notifA1Id);
      expect(detail.userId).toBe(userAId);
      expect(detail.module).toBe('ORDERS');
      expect(detail.type).toBe('ORDER_CREATED');
      expect(detail.title).toBe('Notificación A1');
      expect(detail.referenceId).toBe('ref-order-99');
      expect(detail.referenceType).toBe('Order');
      expect(detail.createdAt).toBeDefined();
      expect((detail as any).user).toBeUndefined(); // Sin relación pesada User
    });

    it('2. Recurso inexistente: debe lanzar 404 NotFoundException', async () => {
      await expect(service.findOne(nonExistentId, userAId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('3. Rechazo de recurso de otro usuario (Ownership): User A intentando ver notif de User B debe lanzar 404 NotFoundException', async () => {
      await expect(service.findOne(notifB1Id, userAId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('4. Recurso con Soft Delete: debe lanzar 404 NotFoundException', async () => {
      // Soft delete item first
      await service.softDelete(notifA1Id, userAId);

      await expect(service.findOne(notifA1Id, userAId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('Subtarea 16 & 17 & 18: DELETE /:id - Soft Delete, Exclusión e Idempotencia', () => {
    it('1. Soft Delete exitoso: debe establecer deletedAt en la fila física preservando isRead y readAt intactos', async () => {
      const entityBefore = dbStore.get(notifA1Id)!;
      const initialIsRead = entityBefore.isRead;
      const initialReadAt = entityBefore.readAt;

      await service.softDelete(notifA1Id, userAId);

      const entityAfter = dbStore.get(notifA1Id)!;

      // Physical row still exists in DB store
      expect(entityAfter).toBeDefined();
      // deletedAt timestamp is set
      expect(entityAfter.deletedAt).toBeInstanceOf(Date);
      // isRead and readAt are preserved without artificial alteration
      expect(entityAfter.isRead).toBe(initialIsRead);
      expect(entityAfter.readAt).toBe(initialReadAt);
    });

    it('2. Exclusión en consultas tras Soft Delete: queda excluido inmediatamente de list, unread y countUnread', async () => {
      const initialUnreadCount = await service.getUnreadCount(userAId);
      expect(initialUnreadCount.data.unreadCount).toBe(1);

      // Perform soft delete
      await service.softDelete(notifA1Id, userAId);

      // Verify exclusion in list queries
      const list = await service.findAll(userAId, {
        page: 1,
        limit: 10,
      } as any);
      expect(list.items.some((n) => n.id === notifA1Id)).toBe(false);

      const unreadList = await service.findUnread(userAId, {
        page: 1,
        limit: 10,
      } as any);
      expect(unreadList.items.some((n) => n.id === notifA1Id)).toBe(false);

      const countAfter = await service.getUnreadCount(userAId);
      expect(countAfter.data.unreadCount).toBe(0);
    });

    it('3. Segundo intento de borrado (Reintento): debe lanzar 404 NotFoundException evitando mutaciones duplicadas', async () => {
      // First delete attempt (success)
      await service.softDelete(notifA1Id, userAId);

      // Second delete attempt (fails with 404)
      await expect(service.softDelete(notifA1Id, userAId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
