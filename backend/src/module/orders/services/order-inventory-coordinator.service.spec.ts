import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ConflictException } from '@nestjs/common';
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
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { PaymentAttempt } from '../../payments/entities/payment-attempt.entity';
import { PaymentAttemptStatus } from '../../payments/enums/payment-attempt-status.enum';
import { OrderStatusHistory } from '../entities/order-status-history.entity';
import { WOMPI_OUTBOX_EVENTS } from '../../payments/wompi/domain/wompi-outbox-events.constants';
import { PaymentIncidentType } from '../../payments/wompi/domain/wompi-domain.contracts';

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

  describe('BE-WOMPI-16: Consumo exclusivo, liberación segura e incidencia por aprobación tardía', () => {
    it('debe rechazar consumeOrderReservations si el pago WOMPI sigue en PENDING o tiene intento UNKNOWN', async () => {
      const mockTxPending: any = {
        findOne: jest.fn().mockImplementation((cls: any) => {
          if (cls === Payment) {
            return Promise.resolve({
              id: 'pay-wmp-1',
              orderId: 'ord-wmp-1',
              paymentMethod: PaymentMethod.WOMPI,
              status: PaymentStatus.PENDING,
            });
          }
          return Promise.resolve(null);
        }),
        find: jest.fn().mockResolvedValue([]),
      };

      await expect(
        service.consumeOrderReservations('ord-wmp-1', mockTxPending),
      ).rejects.toThrow(ConflictException);

      const mockTxUnknown: any = {
        findOne: jest.fn().mockImplementation((cls: any) => {
          if (cls === Payment) {
            return Promise.resolve({
              id: 'pay-wmp-2',
              orderId: 'ord-wmp-2',
              paymentMethod: PaymentMethod.WOMPI,
              status: PaymentStatus.APPROVED,
            });
          }
          return Promise.resolve(null);
        }),
        find: jest.fn().mockResolvedValue([
          {
            id: 'att-unk-1',
            paymentId: 'pay-wmp-2',
            status: PaymentAttemptStatus.UNKNOWN,
          },
        ]),
      };

      await expect(
        service.consumeOrderReservations('ord-wmp-2', mockTxUnknown),
      ).rejects.toThrow(ConflictException);
    });

    it('ante dos confirmaciones concurrentes con pago APPROVED, debe consumir una sola vez con un único descuento físico y Kardex OUT', async () => {
      const reservation: any = {
        id: 'res-wmp-1',
        orderId: 'ord-wmp-app',
        productId: 'prod-1',
        inventoryId: 'inv-1',
        inventoryDetailId: 'det-1',
        quantity: 2,
        status: ReservationStatus.ACTIVE,
        auditNotes: null,
      };
      const inventory: any = { id: 'inv-1', stock: 10, reserved: 2 };
      const detail: any = { id: 'det-1', inventoryId: 'inv-1', stock: 10 };
      const movementsCreated: any[] = [];

      let lockQueue = Promise.resolve();
      const runSerialized = async (fn: () => Promise<any>) => {
        const prev = lockQueue;
        let release!: () => void;
        lockQueue = new Promise<void>((r) => {
          release = r;
        });
        await prev;
        try {
          return await fn();
        } finally {
          release();
        }
      };

      const makeTx = (): any => ({
        findOne: jest.fn().mockImplementation((cls: any) => {
          if (cls === Payment) {
            return Promise.resolve({
              id: 'pay-app-1',
              orderId: 'ord-wmp-app',
              paymentMethod: PaymentMethod.WOMPI,
              status: PaymentStatus.APPROVED,
            });
          }
          return Promise.resolve(null);
        }),
        find: jest.fn().mockResolvedValue([
          {
            id: 'att-app-1',
            paymentId: 'pay-app-1',
            status: PaymentAttemptStatus.APPROVED,
          },
        ]),
        createQueryBuilder: jest.fn().mockImplementation((cls: any) => ({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([reservation]),
          getOne: jest.fn().mockImplementation(async () => {
            if (cls === Inventory) return inventory;
            if (cls === InventoryDetail) return detail;
            return null;
          }),
        })),
        create: jest.fn().mockImplementation((_cls: any, data: any) => data),
        save: jest.fn().mockImplementation((cls: any, obj: any) => {
          if (cls === InventoryMovement) movementsCreated.push(obj);
          return Promise.resolve(obj);
        }),
      });

      const [r1, r2] = await Promise.all([
        runSerialized(() =>
          service.consumeOrderReservations('ord-wmp-app', makeTx()),
        ),
        runSerialized(() =>
          service.consumeOrderReservations('ord-wmp-app', makeTx()),
        ),
      ]);

      expect(r1.consumedCount + r2.consumedCount).toBe(1);
      expect(inventory.stock).toBe(8);
      expect(detail.stock).toBe(8);
      expect(inventory.reserved).toBe(0);
      expect(reservation.status).toBe(ReservationStatus.CONSUMED);
      expect(reservation.auditNotes).toContain('CONSUMED_AT:');
      expect(movementsCreated).toHaveLength(1);
    });

    it('debe bloquear releaseOrderReservations si el PaymentAttempt está UNKNOWN o bajo conciliación y no incrementar stock físico al liberar', async () => {
      const mockTxBlocked: any = {
        findOne: jest.fn().mockImplementation((cls: any) => {
          if (cls === Payment) {
            return Promise.resolve({
              id: 'pay-unk-1',
              orderId: 'ord-unk-1',
              paymentMethod: PaymentMethod.WOMPI,
              status: PaymentStatus.PENDING,
            });
          }
          return Promise.resolve(null);
        }),
        find: jest.fn().mockResolvedValue([
          {
            id: 'att-unk',
            paymentId: 'pay-unk-1',
            status: PaymentAttemptStatus.UNKNOWN,
          },
        ]),
      };

      await expect(
        service.releaseOrderReservations('ord-unk-1', mockTxBlocked),
      ).rejects.toThrow(ConflictException);

      const inv = { id: 'inv-rel', stock: 5, reserved: 2 };
      const res = {
        id: 'res-rel',
        orderId: 'ord-rel-1',
        inventoryId: 'inv-rel',
        productId: 'prod-1',
        quantity: 2,
        status: ReservationStatus.ACTIVE,
      };
      const mockTxRelease: any = {
        findOne: jest.fn().mockImplementation((cls: any) => {
          if (cls === Inventory) return Promise.resolve(inv);
          return Promise.resolve(null);
        }),
        find: jest.fn().mockResolvedValue([]),
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([res]),
          getOne: jest.fn().mockResolvedValue(inv),
        }),
        create: jest.fn().mockImplementation((_cls: any, d: any) => d),
        save: jest
          .fn()
          .mockImplementation((_cls: any, d: any) => Promise.resolve(d)),
      };

      const released = await service.releaseOrderReservations(
        'ord-rel-1',
        mockTxRelease,
      );
      expect(released.releasedCount).toBe(1);
      expect(inv.reserved).toBe(0);
      expect(inv.stock).toBe(5);
    });

    it('handleLateWompiApproval debe registrar incidencia financiera sin sobre-vender ni simular devolución bancaria', async () => {
      const order: any = { id: 'ord-late-1', status: OrderStatus.CANCELLED };
      const payment: any = {
        id: 'pay-late-1',
        orderId: 'ord-late-1',
        paymentMethod: PaymentMethod.WOMPI,
        status: PaymentStatus.CANCELLED,
      };
      const savedHistory: any[] = [];

      const mockTx: any = {
        findOne: jest.fn().mockImplementation((cls: any) => {
          if (cls === Order) return Promise.resolve(order);
          if (cls === Payment) return Promise.resolve(payment);
          return Promise.resolve(null);
        }),
        create: jest.fn().mockImplementation((_cls: any, d: any) => d),
        save: jest.fn().mockImplementation((cls: any, d: any) => {
          if (cls === OrderStatusHistory) savedHistory.push(d);
          return Promise.resolve(d);
        }),
      };

      const result = await service.handleLateWompiApproval(
        'ord-late-1',
        {
          paymentId: 'pay-late-1',
          paymentAttemptId: 'att-late-1',
          transactionId: 'wmp-tx-late-999',
          authorizationCode: 'AUTH-999',
          amountCents: 4500,
          correlationId: 'corr-late-1',
        },
        mockTx,
      );

      expect(result.incidentRecorded).toBe(true);
      expect(result.stockOversold).toBe(false);
      expect(result.simulatedRefund).toBe(false);
      expect(result.outboxPayload.incidentType).toBe(
        PaymentIncidentType.LATE_PAYMENT_AFTER_CANCELLATION,
      );
      expect(payment.status).toBe(PaymentStatus.APPROVED);
      expect(order.status).toBe(OrderStatus.CANCELLED);
      expect(savedHistory).toHaveLength(1);
      expect(savedHistory[0].notes).toContain('INCIDENCIA_FINANCIERA');
      expect(WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_LATE_INCIDENT).toBe(
        'payment.wompi.late_incident',
      );
    });
  });
});
