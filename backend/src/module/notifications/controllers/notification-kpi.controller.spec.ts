import { Test, TestingModule } from '@nestjs/testing';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from '../services/notifications.service';
import { NotificationKpiService } from '../services/notification-kpi.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { NotificationRateLimiterGuard } from '../guards/notification-rate-limiter.guard';

describe('NotificationsController KPI Endpoints Unit Tests', () => {
  let controller: NotificationsController;
  let kpiService: jest.Mocked<Partial<NotificationKpiService>>;

  beforeEach(async () => {
    kpiService = {
      getPendingOrdersCount: jest.fn(),
      getOutOfStockProductsCount: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [NotificationsController],
      providers: [
        {
          provide: NotificationsService,
          useValue: {},
        },
        {
          provide: NotificationKpiService,
          useValue: kpiService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: jest.fn(() => true) })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: jest.fn(() => true) })
      .overrideGuard(NotificationRateLimiterGuard)
      .useValue({ canActivate: jest.fn(() => true) })
      .compile();

    controller = module.get<NotificationsController>(NotificationsController);
  });

  describe('GET /api/v1/notifications/kpis/pending-orders', () => {
    it('Subtask 8 & 18: should return 200 OK with { count: 0 } when pending orders is 0', async () => {
      (kpiService.getPendingOrdersCount as jest.Mock).mockResolvedValue({
        count: 0,
      });

      const response = await controller.getPendingOrdersKpi();

      expect(response).toEqual({ count: 0 });
      expect(kpiService.getPendingOrdersCount).toHaveBeenCalledTimes(1);
    });

    it('Subtask 16: should return 200 OK with { count: 12 } for multiple pending orders', async () => {
      (kpiService.getPendingOrdersCount as jest.Mock).mockResolvedValue({
        count: 12,
      });

      const response = await controller.getPendingOrdersKpi();

      expect(response).toEqual({ count: 12 });
      expect(kpiService.getPendingOrdersCount).toHaveBeenCalledTimes(1);
    });
  });

  describe('GET /api/v1/notifications/kpis/out-of-stock-products', () => {
    it('Subtask 8 & 18: should return 200 OK with { count: 0 } when out-of-stock products is 0', async () => {
      (kpiService.getOutOfStockProductsCount as jest.Mock).mockResolvedValue({
        count: 0,
      });

      const response = await controller.getOutOfStockProductsKpi();

      expect(response).toEqual({ count: 0 });
      expect(kpiService.getOutOfStockProductsCount).toHaveBeenCalledTimes(1);
    });

    it('Subtask 17: should return 200 OK with { count: 5 } for multiple out-of-stock products', async () => {
      (kpiService.getOutOfStockProductsCount as jest.Mock).mockResolvedValue({
        count: 5,
      });

      const response = await controller.getOutOfStockProductsKpi();

      expect(response).toEqual({ count: 5 });
      expect(kpiService.getOutOfStockProductsCount).toHaveBeenCalledTimes(1);
    });
  });

  describe('Authorization & Permissions Guards (Subtasks 9, 18, 20)', () => {
    it('Subtask 18 & 9: should be protected with JwtAuthGuard, PermissionsGuard and RequirePermissions(notifications.read)', () => {
      const guards = Reflect.getMetadata('__guards__', NotificationsController);
      expect(guards).toBeDefined();
      expect(guards.length).toBeGreaterThanOrEqual(2);

      const pendingOrdersMetadata = Reflect.getMetadata(
        'permissions',
        NotificationsController.prototype.getPendingOrdersKpi,
      );
      expect(pendingOrdersMetadata).toEqual(['notifications.read']);

      const outOfStockMetadata = Reflect.getMetadata(
        'permissions',
        NotificationsController.prototype.getOutOfStockProductsKpi,
      );
      expect(outOfStockMetadata).toEqual(['notifications.read']);
    });

    it('Subtask 20: should only expose MVP card endpoints (pending-orders, out-of-stock-products) and omit returns', () => {
      const controllerMethods = Object.getOwnPropertyNames(
        NotificationsController.prototype,
      );
      expect(controllerMethods).toContain('getPendingOrdersKpi');
      expect(controllerMethods).toContain('getOutOfStockProductsKpi');
      expect(controllerMethods).not.toContain('getReturnsKpi');
    });
  });
});
