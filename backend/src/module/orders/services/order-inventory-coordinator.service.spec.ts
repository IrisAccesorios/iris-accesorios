import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { OrderInventoryCoordinatorService } from './order-inventory-coordinator.service';
import { InventoryReservation } from '../../inventory/entities/inventory-reservation.entity';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { InventoryDetail } from '../../inventory/entities/inventory-detail.entity';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { ReservationStatus } from '../../inventory/enums/reservation-status.enum';
import { OrderStatus } from '../enums/order-status.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { Order } from '../entities/order.entity';
import { Payment } from '../../payments/entities/payment.entity';

describe('OrderInventoryCoordinatorService', () => {
  let service: OrderInventoryCoordinatorService;

  const mockReservationRepo = {
    find: jest.fn(),
    save: jest.fn(),
    manager: {
      transaction: jest.fn(),
    },
  };

  const mockInventoryRepo = {
    findOne: jest.fn(),
    save: jest.fn(),
  };

  const mockDetailRepo = {
    findOne: jest.fn(),
    save: jest.fn(),
  };

  const mockMovementRepo = {
    save: jest.fn(),
  };

  const mockPublisher = {
    publishStockChanged: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrderInventoryCoordinatorService,
        {
          provide: getRepositoryToken(InventoryReservation),
          useValue: mockReservationRepo,
        },
        {
          provide: getRepositoryToken(Inventory),
          useValue: mockInventoryRepo,
        },
        {
          provide: getRepositoryToken(InventoryDetail),
          useValue: mockDetailRepo,
        },
        {
          provide: getRepositoryToken(InventoryMovement),
          useValue: mockMovementRepo,
        },
      ],
    }).compile();

    service = module.get<OrderInventoryCoordinatorService>(
      OrderInventoryCoordinatorService,
    );
  });

  describe('releaseOrderReservations', () => {
    it('debe retornar releasedCount 0 si la orden no posee reservas registradas', async () => {
      const mockTx: any = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([]),
        }),
      };

      const result = await service.releaseOrderReservations(
        'order-uuid-1',
        mockTx,
      );

      expect(result.releasedCount).toBe(0);
    });

    it('debe omitir de forma idempotente las reservas que ya estaban liberadas', async () => {
      const mockTx: any = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([
            {
              id: 'res-1',
              status: ReservationStatus.RELEASED,
              quantity: 2,
            },
          ]),
        }),
      };

      const result = await service.releaseOrderReservations(
        'order-uuid-1',
        mockTx,
      );

      expect(result.releasedCount).toBe(0);
    });

    it('debe lanzar BadRequestException si una reserva ya fue consumida fisicamente', async () => {
      const mockTx: any = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([
            {
              id: 'res-consumed',
              status: ReservationStatus.CONSUMED,
              quantity: 1,
            },
          ]),
        }),
      };

      await expect(
        service.releaseOrderReservations('order-uuid-1', mockTx),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe liberar exitosamente reservas activas restaurando stock e insertando movimiento', async () => {
      const reservation = {
        id: 'res-active',
        status: ReservationStatus.ACTIVE,
        quantity: 2,
        productId: 'prod-uuid-1',
        inventoryDetailId: 'detail-uuid-1',
      };

      const detail = {
        id: 'detail-uuid-1',
        stock: 5,
        inventoryId: 'inv-uuid-1',
      };

      const inventory = {
        id: 'inv-uuid-1',
        stock: 10,
        reserved: 2,
      };

      const mockTx: any = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([reservation]),
          getOne: jest.fn().mockResolvedValue(inventory),
        }),
        findOne: jest
          .fn()
          .mockResolvedValueOnce(detail)
          .mockResolvedValueOnce(inventory),
        save: jest.fn().mockImplementation((entityClass, obj) => obj),
        create: jest.fn().mockImplementation((entityClass, obj) => obj),
      };

      const result = await service.releaseOrderReservations(
        'order-uuid-1',
        mockTx,
      );

      expect(result.releasedCount).toBe(1);
      expect(reservation.status).toBe(ReservationStatus.RELEASED);
      expect(inventory.reserved).toBe(0);
      expect(mockTx.create).toHaveBeenCalled();
    });
  });

  describe('consumeOrderReservations', () => {
    it('debe retornar consumedCount 0 si no existen reservas registradas', async () => {
      const mockTx: any = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([]),
        }),
      };

      const result = await service.consumeOrderReservations(
        'order-uuid-1',
        mockTx,
      );

      expect(result.consumedCount).toBe(0);
    });

    it('debe omitir de forma idempotente reservas que ya fueron consumidas previamente', async () => {
      const mockTx: any = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([
            {
              id: 'res-already-consumed',
              status: ReservationStatus.CONSUMED,
              quantity: 3,
            },
          ]),
        }),
      };

      const result = await service.consumeOrderReservations(
        'order-uuid-1',
        mockTx,
      );

      expect(result.consumedCount).toBe(0);
    });

    it('debe lanzar BadRequestException si la reserva se encuentra liberada', async () => {
      const mockTx: any = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([
            {
              id: 'res-released',
              status: ReservationStatus.RELEASED,
              quantity: 2,
            },
          ]),
        }),
      };

      await expect(
        service.consumeOrderReservations('order-uuid-1', mockTx),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe consumir exitosamente la reserva descontando stock logico e insertando movimiento OUT', async () => {
      const reservation = {
        id: 'res-to-consume',
        status: ReservationStatus.ACTIVE,
        quantity: 1,
        productId: 'prod-uuid-1',
        inventoryDetailId: 'detail-uuid-1',
      };

      const detail = {
        id: 'detail-uuid-1',
        stock: 5,
        inventoryId: 'inv-uuid-1',
      };

      const inventory = {
        id: 'inv-uuid-1',
        stock: 10,
        reserved: 1,
      };

      const mockTx: any = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([reservation]),
          getOne: jest.fn().mockResolvedValue(inventory),
        }),
        findOne: jest
          .fn()
          .mockResolvedValueOnce(detail)
          .mockResolvedValueOnce(inventory),
        save: jest.fn().mockImplementation((entityClass, obj) => obj),
        create: jest.fn().mockImplementation((entityClass, obj) => obj),
      };

      const result = await service.consumeOrderReservations(
        'order-uuid-1',
        mockTx,
        'correlation-uuid-test',
      );

      expect(result.consumedCount).toBe(1);
      expect(reservation.status).toBe(ReservationStatus.CONSUMED);
      expect(mockTx.create).toHaveBeenCalled();
    });
  });

  describe('checkAndReleaseExpiredReservations', () => {
    it('debe procesar y cancelar ordenes vencidas no pagadas', async () => {
      const expiredOrder = {
        id: 'order-expired-1',
        status: OrderStatus.PENDING,
        paymentDeadline: new Date(Date.now() - 3600000),
      };

      const payment = {
        id: 'pay-1',
        orderId: 'order-expired-1',
        status: PaymentStatus.PENDING,
      };

      const mockTx: any = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest
            .fn()
            .mockResolvedValueOnce([expiredOrder])
            .mockResolvedValueOnce([]), // for releaseOrderReservations query builder
        }),
        findOne: jest.fn().mockResolvedValue(payment),
        save: jest.fn().mockImplementation((entityClass, obj) => obj),
        create: jest.fn().mockImplementation((entityClass, obj) => obj),
      };

      const result = await service.checkAndReleaseExpiredReservations(mockTx);

      expect(result.cancelledOrdersCount).toBe(1);
      expect(expiredOrder.status).toBe(OrderStatus.CANCELLED);
      expect(payment.status).toBe(PaymentStatus.CANCELLED);
    });

    it('debe ignorar ordenes si su pago ya fue aprobado a pesar de la fecha limite', async () => {
      const expiredOrder = {
        id: 'order-expired-paid',
        status: OrderStatus.PENDING,
        paymentDeadline: new Date(Date.now() - 3600000),
      };

      const payment = {
        id: 'pay-approved',
        orderId: 'order-expired-paid',
        status: PaymentStatus.APPROVED,
      };

      const mockTx: any = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([expiredOrder]),
        }),
        findOne: jest.fn().mockResolvedValue(payment),
        save: jest.fn(),
      };

      const result = await service.checkAndReleaseExpiredReservations(mockTx);

      expect(result.cancelledOrdersCount).toBe(0);
      expect(expiredOrder.status).toBe(OrderStatus.PENDING);
    });
  });
});
