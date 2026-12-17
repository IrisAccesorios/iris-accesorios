import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { NotificationsController } from '../controllers/notifications.controller';
import { NotificationKpiService } from './notification-kpi.service';
import { User } from '../../users/entities/user.entity';
import { NotificationEntity } from '../entities/notification.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';
import { GetNotificationsQueryDto } from '../dto/get-notifications-query.dto';
import { MarkNotificationsAsReadDto } from '../dto/mark-notifications-as-read.dto';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { NotificationRateLimiterGuard } from '../guards/notification-rate-limiter.guard';
import { resolveUserAllowedNotificationModules } from '../constants/notification-category-mapping';

describe('BE-EQP02-08: Notifications & Counters Permission Filtering Spec', () => {
  let service: NotificationsService;
  let repository: NotificationsRepository;
  let controller: NotificationsController;
  let kpiService: jest.Mocked<Partial<NotificationKpiService>>;

  const userEmployeeId = '11111111-1111-4111-a111-111111111111';
  const userAdminId = '22222222-2222-4222-a222-222222222222';

  let mockNotifications: NotificationEntity[];

  beforeEach(async () => {
    mockNotifications = [
      {
        id: '00000000-0000-4000-8000-000000000001',
        userId: userEmployeeId,
        module: 'ORDERS',
        type: 'ORDER_PENDING_CONFIRMATION',
        title: 'Pedido Pendiente',
        message: 'Pedido #1001 requiere confirmación',
        priority: NotificationPriority.HIGH,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        createdAt: new Date('2026-11-15T10:00:00Z'),
        updatedAt: new Date('2026-11-15T10:00:00Z'),
        deletedAt: null,
      } as NotificationEntity,
      {
        id: '00000000-0000-4000-8000-000000000002',
        userId: userEmployeeId,
        module: 'INVENTORY',
        type: 'INVENTORY_LOW_STOCK',
        title: 'Stock Bajo',
        message: 'Producto SKU-001 bajo mínimo',
        priority: NotificationPriority.HIGH,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        createdAt: new Date('2026-11-15T11:00:00Z'),
        updatedAt: new Date('2026-11-15T11:00:00Z'),
        deletedAt: null,
      } as NotificationEntity,
      {
        id: '00000000-0000-4000-8000-000000000003',
        userId: userEmployeeId,
        module: 'CUSTOMERS',
        type: 'CUSTOMER_REGISTERED',
        title: 'Cliente Registrado',
        message: 'Nuevo cliente en tienda',
        priority: NotificationPriority.LOW,
        status: NotificationStatus.NEW,
        isRead: false,
        readAt: null,
        createdAt: new Date('2026-11-15T12:00:00Z'),
        updatedAt: new Date('2026-11-15T12:00:00Z'),
        deletedAt: null,
      } as NotificationEntity,
      {
        id: '00000000-0000-4000-8000-000000000004',
        userId: userEmployeeId,
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'Pedido Entregado',
        message: 'Pedido #999 entregado',
        priority: NotificationPriority.MEDIUM,
        status: NotificationStatus.RESOLVED,
        isRead: true,
        readAt: new Date('2026-11-15T09:00:00Z'),
        createdAt: new Date('2026-11-15T08:00:00Z'),
        updatedAt: new Date('2026-11-15T09:00:00Z'),
        deletedAt: null,
      } as NotificationEntity,
    ];

    const mockRepo: any = {
      findAllPaginated: jest.fn(
        async (params: {
          userId?: string;
          query: GetNotificationsQueryDto;
          isAdmin?: boolean;
          allowedModules?: string[] | null;
        }) => {
          let list = mockNotifications.filter((n) => !n.deletedAt);
          if (params.userId && !params.isAdmin) {
            list = list.filter((n) => n.userId === params.userId);
          }
          if (
            !params.isAdmin &&
            params.allowedModules !== undefined &&
            params.allowedModules !== null
          ) {
            if (params.allowedModules.length === 0) {
              return [[], 0];
            }
            if (params.query.module) {
              const reqMod = params.query.module.trim().toUpperCase();
              if (!params.allowedModules.includes(reqMod)) {
                return [[], 0];
              }
              list = list.filter((n) => n.module === reqMod);
            } else {
              list = list.filter((n) =>
                params.allowedModules!.includes(n.module),
              );
            }
          } else if (params.query.module) {
            list = list.filter(
              (n) => n.module === params.query.module!.trim().toUpperCase(),
            );
          }

          if (typeof params.query.isRead === 'boolean') {
            list = list.filter((n) => n.isRead === params.query.isRead);
          }

          const page = params.query.page || 1;
          const limit = params.query.limit || 20;
          const paged = list.slice((page - 1) * limit, page * limit);
          return [paged, list.length];
        },
      ),

      countUnread: jest.fn(
        async (userId: string, allowedModules?: string[] | null) => {
          let list = mockNotifications.filter(
            (n) => n.userId === userId && !n.isRead && !n.deletedAt,
          );
          if (allowedModules !== undefined && allowedModules !== null) {
            if (allowedModules.length === 0) return 0;
            list = list.filter((n) => allowedModules.includes(n.module));
          }
          return list.length;
        },
      ),

      findById: jest.fn(
        async (
          id: string,
          userId?: string,
          isAdmin?: boolean,
          allowedModules?: string[] | null,
        ) => {
          const item = mockNotifications.find(
            (n) =>
              n.id === id &&
              (!userId || isAdmin || n.userId === userId) &&
              !n.deletedAt,
          );
          if (!item) return null;
          if (
            !isAdmin &&
            allowedModules !== undefined &&
            allowedModules !== null
          ) {
            if (
              allowedModules.length === 0 ||
              !allowedModules.includes(item.module)
            ) {
              return null;
            }
          }
          return item;
        },
      ),

      markAsRead: jest.fn(
        async (
          id: string,
          userId?: string,
          isAdmin?: boolean,
          allowedModules?: string[] | null,
        ) => {
          const item = await mockRepo.findById(
            id,
            userId,
            isAdmin,
            allowedModules,
          );
          if (!item) return null;
          item.isRead = true;
          item.readAt = new Date();
          item.status = NotificationStatus.RESOLVED;
          return item;
        },
      ),

      markBatchAsReadTransactional: jest.fn(
        async (
          userId: string,
          notificationIds: string[],
          em?: any,
          allowedModules?: string[] | null,
          isAdmin?: boolean,
        ) => {
          const accessible = mockNotifications.filter(
            (n) =>
              notificationIds.includes(n.id) &&
              n.userId === userId &&
              !n.deletedAt &&
              (isAdmin ||
                allowedModules === undefined ||
                allowedModules === null ||
                allowedModules.includes(n.module)),
          );

          if (accessible.length !== notificationIds.length) {
            throw new NotFoundException(
              'Una o más notificaciones del lote no fueron encontradas o no pertenecen al usuario',
            );
          }

          let updatedCount = 0;
          let alreadyReadCount = 0;
          for (const notif of accessible) {
            if (!notif.isRead) {
              notif.isRead = true;
              notif.readAt = new Date();
              notif.status = NotificationStatus.RESOLVED;
              updatedCount++;
            } else {
              alreadyReadCount++;
            }
          }
          return {
            requestedCount: notificationIds.length,
            updatedCount,
            alreadyReadCount,
          };
        },
      ),

      markAllAsRead: jest.fn(
        async (
          userId: string,
          em?: any,
          allowedModules?: string[] | null,
          isAdmin?: boolean,
        ) => {
          if (
            !isAdmin &&
            allowedModules !== undefined &&
            allowedModules !== null &&
            allowedModules.length === 0
          ) {
            return 0;
          }
          let affected = 0;
          for (const notif of mockNotifications) {
            if (
              notif.userId === userId &&
              !notif.isRead &&
              !notif.deletedAt &&
              (isAdmin ||
                allowedModules === undefined ||
                allowedModules === null ||
                allowedModules.includes(notif.module))
            ) {
              notif.isRead = true;
              notif.readAt = new Date();
              notif.status = NotificationStatus.RESOLVED;
              affected++;
            }
          }
          return affected;
        },
      ),

      softDelete: jest.fn(
        async (
          id: string,
          userId?: string,
          isAdmin?: boolean,
          allowedModules?: string[] | null,
        ) => {
          const item = await mockRepo.findById(
            id,
            userId,
            isAdmin,
            allowedModules,
          );
          if (!item) return false;
          item.deletedAt = new Date();
          return true;
        },
      ),
    };

    kpiService = {
      getPendingOrdersCount: jest.fn().mockResolvedValue({ count: 5 }),
      getOutOfStockProductsCount: jest.fn().mockResolvedValue({ count: 3 }),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [NotificationsController],
      providers: [
        NotificationsService,
        {
          provide: NotificationsRepository,
          useValue: mockRepo,
        },
        {
          provide: NotificationKpiService,
          useValue: kpiService,
        },
        {
          provide: getRepositoryToken(User),
          useValue: { findOne: jest.fn() },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(NotificationRateLimiterGuard)
      .useValue({ canActivate: () => true })
      .compile();

    service = moduleRef.get<NotificationsService>(NotificationsService);
    repository = moduleRef.get<NotificationsRepository>(
      NotificationsRepository,
    );
    controller = moduleRef.get<NotificationsController>(
      NotificationsController,
    );
  });

  describe('Escenario 1: Usuario con módulo orders', () => {
    it('sólo recibe notificaciones de pedidos y el contador no leídas refleja exclusivamente pedidos', async () => {
      const user = {
        id: userEmployeeId,
        roles: ['EMPLEADO'],
        modulePermissions: ['orders'],
        isPrivileged: false,
      };

      const result = await controller.findAll(
        user,
        new GetNotificationsQueryDto(),
      );
      expect(result.items.length).toBe(2);
      expect(result.items.every((n) => n.module === 'ORDERS')).toBe(true);
      expect(result.unreadCount).toBe(1);

      const unreadCountRes = await controller.getUnreadCountPath(user);
      expect(unreadCountRes.count).toBe(1);
    });
  });

  describe('Escenario 2: Usuario con múltiples módulos (orders + inventory)', () => {
    it('recibe notificaciones de ambos módulos de forma paginada y consistente', async () => {
      const user = {
        id: userEmployeeId,
        roles: ['EMPLEADO'],
        modulePermissions: ['orders', 'inventory'],
        isPrivileged: false,
      };

      const result = await controller.findAll(
        user,
        new GetNotificationsQueryDto(),
      );
      expect(result.items.length).toBe(3);
      expect(result.items.some((n) => n.module === 'ORDERS')).toBe(true);
      expect(result.items.some((n) => n.module === 'INVENTORY')).toBe(true);
      expect(result.items.some((n) => n.module === 'CUSTOMERS')).toBe(false);
      expect(result.unreadCount).toBe(2);
    });
  });

  describe('Escenario 3: Usuario sin módulos asignados ([])', () => {
    it('recibe lista vacía (total = 0) y contador 0 bajo predicado 1 = 0', async () => {
      const user = {
        id: userEmployeeId,
        roles: ['EMPLEADO'],
        modulePermissions: [],
        isPrivileged: false,
      };

      const result = await controller.findAll(
        user,
        new GetNotificationsQueryDto(),
      );
      expect(result.items.length).toBe(0);
      expect(result.meta.total).toBe(0);
      expect(result.unreadCount).toBe(0);

      const unreadCountRes = await controller.getUnreadCountPath(user);
      expect(unreadCountRes.count).toBe(0);
    });
  });

  describe('Escenario 4: Acceso individual a notificación de módulo no asignado', () => {
    it('GET /:id y PATCH /:id/read responden 404 Not Found protegiendo IDOR entre módulos', async () => {
      const userWithOrdersOnly = {
        id: userEmployeeId,
        roles: ['EMPLEADO'],
        modulePermissions: ['orders'],
        isPrivileged: false,
      };

      const inventoryNotifId = '00000000-0000-4000-8000-000000000002';

      await expect(
        controller.findOne(userWithOrdersOnly, inventoryNotifId),
      ).rejects.toThrow(NotFoundException);

      await expect(
        controller.markAsRead(userWithOrdersOnly, inventoryNotifId),
      ).rejects.toThrow(NotFoundException);

      await expect(
        controller.remove(userWithOrdersOnly, inventoryNotifId),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('Escenario 5: Mutaciones masivas PATCH /read y PATCH /read-all', () => {
    it('PATCH /read-all sólo marca notificaciones de los módulos asignados al usuario', async () => {
      const userWithOrdersOnly = {
        id: userEmployeeId,
        roles: ['EMPLEADO'],
        modulePermissions: ['orders'],
        isPrivileged: false,
      };

      const response = await controller.markAllAsRead(userWithOrdersOnly);
      expect(response.updatedCount).toBe(1);
      expect(response.unreadCount).toBe(0);

      const inventoryNotif = mockNotifications.find(
        (n) => n.id === '00000000-0000-4000-8000-000000000002',
      );
      expect(inventoryNotif?.isRead).toBe(false);
    });

    it('PATCH /read rechaza el lote completo con 404 si contiene IDs de módulos no asignados', async () => {
      const userWithOrdersOnly = {
        id: userEmployeeId,
        roles: ['EMPLEADO'],
        modulePermissions: ['orders'],
        isPrivileged: false,
      };

      const dto: MarkNotificationsAsReadDto = {
        notificationIds: [
          '00000000-0000-4000-8000-000000000001',
          '00000000-0000-4000-8000-000000000002',
        ],
      };

      await expect(
        controller.markBatchAsRead(userWithOrdersOnly, dto),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('Escenario 6: Control de acceso a KPIs de analíticas', () => {
    it('retorna 403 Forbidden si el usuario carece del módulo correspondiente', async () => {
      const userWithoutOrders = {
        id: userEmployeeId,
        roles: ['EMPLEADO'],
        modulePermissions: ['customers'],
        isPrivileged: false,
      };

      await expect(
        controller.getPendingOrdersKpi(userWithoutOrders),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        controller.getOutOfStockProductsKpi(userWithoutOrders),
      ).rejects.toThrow(ForbiddenException);
    });

    it('retorna 200 OK si el usuario posee el módulo asignado', async () => {
      const userWithOrders = {
        id: userEmployeeId,
        roles: ['EMPLEADO'],
        modulePermissions: ['orders', 'inventory'],
        isPrivileged: false,
      };

      const ordersKpi = await controller.getPendingOrdersKpi(userWithOrders);
      expect(ordersKpi).toEqual({ count: 5 });

      const stockKpi =
        await controller.getOutOfStockProductsKpi(userWithOrders);
      expect(stockKpi).toEqual({ count: 3 });
    });

    it('retorna 200 OK sin restricciones para usuarios ADMIN / SUPERADMIN', async () => {
      const adminUser = {
        id: userAdminId,
        roles: ['ADMIN'],
        modulePermissions: [],
        isPrivileged: true,
      };

      const ordersKpi = await controller.getPendingOrdersKpi(adminUser);
      expect(ordersKpi).toEqual({ count: 5 });

      const stockKpi = await controller.getOutOfStockProductsKpi(adminUser);
      expect(stockKpi).toEqual({ count: 3 });
    });
  });

  describe('Resolución de Módulos & Bypass Admin en Helper', () => {
    it('resolveUserAllowedNotificationModules retorna null para ADMIN / SUPERADMIN', () => {
      expect(
        resolveUserAllowedNotificationModules({ roles: ['ADMIN'] }),
      ).toBeNull();
      expect(
        resolveUserAllowedNotificationModules({ roles: ['SUPERADMIN'] }),
      ).toBeNull();
      expect(
        resolveUserAllowedNotificationModules({ isPrivileged: true }),
      ).toBeNull();
    });

    it('resolveUserAllowedNotificationModules retorna [] cuando no hay módulos asignados', () => {
      expect(
        resolveUserAllowedNotificationModules({
          roles: ['EMPLEADO'],
          modulePermissions: [],
        }),
      ).toEqual([]);
      expect(
        resolveUserAllowedNotificationModules({ roles: ['EMPLEADO'] }),
      ).toEqual([]);
      expect(resolveUserAllowedNotificationModules(null)).toEqual([]);
    });

    it('resolveUserAllowedNotificationModules normaliza códigos canónicos a DB uppercase', () => {
      const res = resolveUserAllowedNotificationModules({
        roles: ['EMPLEADO'],
        modulePermissions: ['orders', 'inventory', 'invalid_mod'],
      });
      expect(res).toEqual(['ORDERS', 'INVENTORY']);
    });
  });
});
