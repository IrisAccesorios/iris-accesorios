import { Test, TestingModule } from '@nestjs/testing';
import { InternalServerErrorException } from '@nestjs/common';
import { NotificationKpiService } from './notification-kpi.service';
import {
  ORDERS_QUERY_PORT,
  OrdersQueryPort,
} from '../interfaces/orders-query.port';
import {
  INVENTORY_QUERY_PORT,
  InventoryQueryPort,
} from '../interfaces/inventory-query.port';

describe('NotificationKpiService Unit Tests', () => {
  let service: NotificationKpiService;
  let ordersQueryPort: jest.Mocked<OrdersQueryPort>;
  let inventoryQueryPort: jest.Mocked<InventoryQueryPort>;

  beforeEach(async () => {
    ordersQueryPort = {
      countPendingOrders: jest.fn(),
    };

    inventoryQueryPort = {
      countOutOfStockProducts: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationKpiService,
        {
          provide: ORDERS_QUERY_PORT,
          useValue: ordersQueryPort,
        },
        {
          provide: INVENTORY_QUERY_PORT,
          useValue: inventoryQueryPort,
        },
      ],
    }).compile();

    service = module.get<NotificationKpiService>(NotificationKpiService);
    jest.spyOn((service as any).logger, 'error').mockImplementation(() => {});
  });

  describe('Pending Orders KPI (getPendingOrdersCount)', () => {
    it('Subtask 16: should return count = 0 when there are 0 pending orders', async () => {
      ordersQueryPort.countPendingOrders.mockResolvedValue(0);

      const result = await service.getPendingOrdersCount();

      expect(result).toEqual({ count: 0 });
      expect(ordersQueryPort.countPendingOrders).toHaveBeenCalledTimes(1);
    });

    it('Subtask 16: should return count = N when there are multiple pending orders', async () => {
      ordersQueryPort.countPendingOrders.mockResolvedValue(15);

      const result = await service.getPendingOrdersCount();

      expect(result).toEqual({ count: 15 });
      expect(ordersQueryPort.countPendingOrders).toHaveBeenCalledTimes(1);
    });

    it('Subtask 14: should catch domain exception and throw 500 InternalServerErrorException without leaking stack trace', async () => {
      ordersQueryPort.countPendingOrders.mockRejectedValue(
        new Error('Database connection failed'),
      );

      await expect(service.getPendingOrdersCount()).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });

  describe('Out of Stock Products KPI (getOutOfStockProductsCount)', () => {
    it('Subtask 17: should return count = 0 when there are 0 out-of-stock products', async () => {
      inventoryQueryPort.countOutOfStockProducts.mockResolvedValue(0);

      const result = await service.getOutOfStockProductsCount();

      expect(result).toEqual({ count: 0 });
      expect(inventoryQueryPort.countOutOfStockProducts).toHaveBeenCalledTimes(
        1,
      );
    });

    it('Subtask 17: should return count = N when there are multiple out-of-stock products', async () => {
      inventoryQueryPort.countOutOfStockProducts.mockResolvedValue(8);

      const result = await service.getOutOfStockProductsCount();

      expect(result).toEqual({ count: 8 });
      expect(inventoryQueryPort.countOutOfStockProducts).toHaveBeenCalledTimes(
        1,
      );
    });

    it('Subtask 14: should catch domain exception and throw 500 InternalServerErrorException without leaking stack trace', async () => {
      inventoryQueryPort.countOutOfStockProducts.mockRejectedValue(
        new Error('Inventory query failed'),
      );

      await expect(service.getOutOfStockProductsCount()).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });
});
