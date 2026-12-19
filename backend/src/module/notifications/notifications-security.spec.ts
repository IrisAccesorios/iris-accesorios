import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsController } from './controllers/notifications.controller';
import { NotificationsService } from './services/notifications.service';
import { NotificationKpiService } from './services/notification-kpi.service';
import { NotificationsRepository } from './repositories/notifications.repository';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { NotificationPriority } from './enums/notification-priority.enum';
import { NotificationStatus } from './enums/notification-status.enum';
import { NotificationEntity } from './entities/notification.entity';
import { User } from '../users/entities/user.entity';

describe('Notifications Security & Multi-Tenant Isolation Tests', () => {
  let controller: NotificationsController;
  let service: NotificationsService;
  let permissionsGuard: PermissionsGuard;
  let reflector: Reflector;

  const userA = {
    id: 'user-a-uuid-1111-1111-111111111111',
    userId: 'user-a-uuid-1111-1111-111111111111',
    roles: ['OPERATOR'],
    permissions: [
      'notifications.read',
      'notifications.update',
      'notifications.delete',
    ],
  };

  const userB = {
    id: 'user-b-uuid-2222-2222-222222222222',
    userId: 'user-b-uuid-2222-2222-222222222222',
    roles: ['OPERATOR'],
    permissions: [
      'notifications.read',
      'notifications.update',
      'notifications.delete',
    ],
  };

  const adminUser = {
    id: 'admin-uuid-9999-9999-999999999999',
    userId: 'admin-uuid-9999-9999-999999999999',
    roles: ['ADMIN'],
    permissions: [
      'notifications.admin',
      'notifications.read',
      'notifications.update',
    ],
  };

  const notificationA: NotificationEntity = {
    id: 'notif-a-uuid-aaaa-aaaa-aaaaaaaaaaaa',
    userId: userA.id,
    module: 'ORDERS',
    type: 'ORDER_STATUS_CHANGED',
    title: 'Notificación de User A',
    message: 'Mensaje A',
    priority: NotificationPriority.MEDIUM,
    status: NotificationStatus.NEW,
    isRead: false,
    readAt: null,
    referenceId: null,
    referenceType: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    user: {} as any,
  };

  const notificationB: NotificationEntity = {
    id: 'notif-b-uuid-bbbb-bbbb-bbbbbbbbbbbb',
    userId: userB.id,
    module: 'INVENTORY',
    type: 'INVENTORY_LOW_STOCK',
    title: 'Notificación de User B',
    message: 'Mensaje B',
    priority: NotificationPriority.HIGH,
    status: NotificationStatus.NEW,
    isRead: false,
    readAt: null,
    referenceId: null,
    referenceType: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    user: {} as any,
  };

  const mockRepository = {
    createNotification: jest.fn(),
    findAllPaginated: jest.fn(async ({ userId, isAdmin }) => {
      if (isAdmin) {
        return [[notificationA, notificationB], 2];
      }
      if (userId === userA.id) {
        return [[notificationA], 1];
      }
      if (userId === userB.id) {
        return [[notificationB], 1];
      }
      return [[], 0];
    }),
    findById: jest.fn(
      async (id: string, userId?: string, isAdmin?: boolean) => {
        if (id === notificationA.id) {
          if (isAdmin || !userId || userId === userA.id) return notificationA;
          return null;
        }
        if (id === notificationB.id) {
          if (isAdmin || !userId || userId === userB.id) return notificationB;
          return null;
        }
        return null;
      },
    ),
    countUnread: jest.fn(async (userId: string) => {
      if (userId === userA.id) return 1;
      if (userId === userB.id) return 1;
      return 0;
    }),
    markAsRead: jest.fn(
      async (id: string, userId?: string, isAdmin?: boolean) => {
        if (id === notificationA.id && (isAdmin || userId === userA.id)) {
          return { ...notificationA, isRead: true, readAt: new Date() };
        }
        if (id === notificationB.id && (isAdmin || userId === userB.id)) {
          return { ...notificationB, isRead: true, readAt: new Date() };
        }
        return null;
      },
    ),
    markBatchAsRead: jest.fn(async (userId: string, ids: string[]) => {
      let count = 0;
      if (userId === userA.id && ids.includes(notificationA.id)) count++;
      if (userId === userB.id && ids.includes(notificationB.id)) count++;
      return count;
    }),
    markBatchAsReadTransactional: jest.fn(
      async (userId: string, ids: string[]) => {
        for (const id of ids) {
          if (id === notificationA.id && userId !== userA.id) {
            throw new NotFoundException(
              'Una o más notificaciones del lote no fueron encontradas o no pertenecen al usuario',
            );
          }
          if (id === notificationB.id && userId !== userB.id) {
            throw new NotFoundException(
              'Una o más notificaciones del lote no fueron encontradas o no pertenecen al usuario',
            );
          }
          if (id !== notificationA.id && id !== notificationB.id) {
            throw new NotFoundException(
              'Una o más notificaciones del lote no fueron encontradas o no pertenecen al usuario',
            );
          }
        }
        return {
          requestedCount: ids.length,
          updatedCount: ids.length,
          alreadyReadCount: 0,
        };
      },
    ),
    markAllAsRead: jest.fn(async (userId: string) =>
      userId === userA.id ? 1 : 0,
    ),
    softDelete: jest.fn(
      async (id: string, userId?: string, isAdmin?: boolean) => {
        if (id === notificationA.id && (isAdmin || userId === userA.id))
          return true;
        if (id === notificationB.id && (isAdmin || userId === userB.id))
          return true;
        return false;
      },
    ),
  };

  const mockUserRepository = {
    findOne: jest.fn(async ({ where: { id } }: any) => {
      if (id === userA.id || id === userB.id || id === adminUser.id) {
        return { id } as User;
      }
      return null;
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [NotificationsController],
      providers: [
        NotificationsService,
        {
          provide: NotificationKpiService,
          useValue: {
            getPendingOrdersCount: jest.fn(async () => ({ count: 0 })),
            getOutOfStockProductsCount: jest.fn(async () => ({ count: 0 })),
          },
        },
        Reflector,
        PermissionsGuard,
        {
          provide: NotificationsRepository,
          useValue: mockRepository,
        },
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
      ],
    }).compile();

    controller = module.get<NotificationsController>(NotificationsController);
    service = module.get<NotificationsService>(NotificationsService);
    permissionsGuard = module.get<PermissionsGuard>(PermissionsGuard);
    reflector = module.get<Reflector>(Reflector);

    jest.clearAllMocks();
  });

  describe('User Data Isolation (Ownership & Anti-Enumeration)', () => {
    it('User A should list only their own notifications', async () => {
      const result = await controller.findAll(userA, {
        page: 1,
        limit: 20,
      } as any);
      expect(result.items.length).toBe(1);
      expect(result.items[0].id).toBe(notificationA.id);
    });

    it('User A attempting to get notification of User B should receive 404 NotFoundException', async () => {
      await expect(controller.findOne(userA, notificationB.id)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('User A attempting to mark notification of User B as read should receive 404 NotFoundException', async () => {
      await expect(
        controller.markAsRead(userA, notificationB.id),
      ).rejects.toThrow(NotFoundException);
    });

    it('User A attempting to soft delete notification of User B should receive 404 NotFoundException', async () => {
      await expect(controller.remove(userA, notificationB.id)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('User A executing batch update with [A1, B1] (B1 belongs to User B) should reject the batch with 404 NotFoundException', async () => {
      const dto = { notificationIds: [notificationA.id, notificationB.id] };
      await expect(controller.markBatchAsRead(userA, dto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('Admin User should be able to access notification of User B', async () => {
      const notif = await controller.findOne(adminUser, notificationB.id);
      expect(notif.id).toBe(notificationB.id);
    });
  });

  describe('PermissionsGuard Enforcement', () => {
    function createMockContext(
      handler: (...args: any[]) => unknown,
      userPayload?: any,
    ) {
      return {
        getHandler: () => handler,
        getClass: () => NotificationsController,
        switchToHttp: () => ({
          getRequest: () => ({ user: userPayload }),
        }),
      } as any;
    }

    it('should deny access (throw ForbiddenException) if user lacks required permission', () => {
      const userWithoutReadPermission = {
        id: 'user-no-permission',
        roles: ['OPERATOR'],
        permissions: ['some.other.permission'],
      };

      const handler = controller.findAll;
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['notifications.read']);

      const context = createMockContext(handler, userWithoutReadPermission);
      expect(() => permissionsGuard.canActivate(context)).toThrow(
        ForbiddenException,
      );
    });

    it('should allow access if user has required permission', () => {
      const handler = controller.findAll;
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['notifications.read']);

      const context = createMockContext(handler, userA);
      expect(permissionsGuard.canActivate(context)).toBe(true);
    });

    it('should allow access if user has ADMIN role', () => {
      const handler = controller.create;
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['notifications.create']);

      const context = createMockContext(handler, adminUser);
      expect(permissionsGuard.canActivate(context)).toBe(true);
    });
  });
});
