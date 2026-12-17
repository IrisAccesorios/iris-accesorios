import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { InventoryAvailabilityService } from '../services/inventory-availability.service';
import { InventoryReservation } from '../entities/inventory-reservation.entity';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { Inventory } from '../entities/inventory.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { ReservationStatus } from '../enums/reservation-status.enum';
import { Order } from '../../orders/entities/order.entity';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { PaymentAttempt } from '../../payments/entities/payment-attempt.entity';
import { PaymentAttemptStatus } from '../../payments/enums/payment-attempt-status.enum';
import { InventoryEventsPublisherService } from '../services/inventory-events-publisher.service';
import { DataSource } from 'typeorm';

describe('InventoryAvailabilityService - BE-FIX-INV-06: Expiración Automática de Reservas Vencidas', () => {
  let service: InventoryAvailabilityService;
  let mockReservationRepo: any;
  let mockDetailRepo: any;
  let mockVariantConfigRepo: any;
  let mockDataSource: any;
  let mockEventsPublisher: any;

  beforeEach(async () => {
    mockReservationRepo = {
      find: jest.fn(),
      save: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    mockDetailRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
    };

    mockVariantConfigRepo = {
      findOne: jest.fn(),
    };

    mockEventsPublisher = {
      publishAvailabilityUpdated: jest.fn(),
      publishInventoryStockEvent: jest.fn(),
    };

    mockDataSource = {
      transaction: jest.fn(),
      manager: {
        transaction: jest.fn(),
        findOne: jest.fn(),
        save: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryAvailabilityService,
        {
          provide: getRepositoryToken(InventoryReservation),
          useValue: mockReservationRepo,
        },
        {
          provide: getRepositoryToken(InventoryDetail),
          useValue: mockDetailRepo,
        },
        {
          provide: getRepositoryToken(ProductVariantConfig),
          useValue: mockVariantConfigRepo,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
        {
          provide: InventoryEventsPublisherService,
          useValue: mockEventsPublisher,
        },
      ],
    }).compile();

    service = module.get<InventoryAvailabilityService>(
      InventoryAvailabilityService,
    );
  });

  describe('Fase RED: Pruebas unitarias de expiración de reservas vencidas o abandonadas', () => {
    it('debe expirar exitosamente reservas vencidas (expiresAt <= NOW()) transicionando a EXPIRED y decrementando reserved sin mutar stock físico', async () => {
      const now = new Date('2026-10-27T12:00:00Z');
      const pastDate = new Date('2026-10-27T11:00:00Z');

      const expiredReservation: any = {
        id: 'res-expired-1',
        orderId: 'ord-1',
        productId: 'prod-1',
        inventoryId: 'inv-1',
        inventoryDetailId: 'detail-1',
        quantity: 2,
        status: ReservationStatus.ACTIVE,
        expiresAt: pastDate,
      };

      const parentInventory: any = {
        id: 'inv-1',
        stock: 10,
        reserved: 5,
      };

      const inventoryDetail: any = {
        id: 'detail-1',
        stock: 10,
      };

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === InventoryReservation) {
              return {
                setLock: jest.fn().mockReturnThis(),
                setOnLocked: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                orderBy: jest.fn().mockReturnThis(),
                limit: jest.fn().mockReturnThis(),
                getMany: jest.fn().mockResolvedValue([expiredReservation]),
              };
            }
            if (cls === Inventory) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(parentInventory),
              };
            }
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            };
          }),
          findOne: jest.fn().mockImplementation((cls: any, opts: any) => {
            if (cls === Order) {
              return Promise.resolve({
                id: 'ord-1',
                status: OrderStatus.PENDING,
              });
            }
            if (cls === Inventory) {
              return Promise.resolve(parentInventory);
            }
            return Promise.resolve(null);
          }),
          save: jest
            .fn()
            .mockImplementation((cls: any, entity: any) =>
              Promise.resolve(entity || cls),
            ),
        };
        return cb(fakeTx);
      });

      const result = await service.expireAbandonedReservations({
        now,
        batchSize: 10,
      });

      expect(result.expiredCount).toBe(1);
      expect(result.evaluatedCount).toBe(1);
      expect(result.releasedReservedTotal).toBe(2);
      expect(expiredReservation.status).toBe(ReservationStatus.EXPIRED);

      // Decremento exacto del contador de reserva en inventario padre: 5 - 2 = 3
      expect(parentInventory.reserved).toBe(3);

      // Stock físico debe preservarse intacto sin mutación
      expect(parentInventory.stock).toBe(10);
      expect(inventoryDetail.stock).toBe(10);
    });

    it('debe conservar intactas las reservas vigentes (expiresAt > NOW()) sin alterarlas', async () => {
      const now = new Date('2026-10-27T12:00:00Z');

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            setOnLocked: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            getMany: jest.fn().mockResolvedValue([]), // Ninguna reserva expirada encontrada
          }),
        };
        return cb(fakeTx);
      });

      const result = await service.expireAbandonedReservations({ now });

      expect(result.evaluatedCount).toBe(0);
      expect(result.expiredCount).toBe(0);
      expect(result.releasedReservedTotal).toBe(0);
    });

    it('debe omitir y no expirar reservas asociadas a órdenes DELIVERED o reservas ya en CONSUMED', async () => {
      const now = new Date('2026-10-27T12:00:00Z');
      const pastDate = new Date('2026-10-27T11:00:00Z');

      const deliveredLinkedRes: any = {
        id: 'res-del-1',
        orderId: 'ord-del-1',
        status: ReservationStatus.ACTIVE,
        quantity: 1,
        expiresAt: pastDate,
      };

      const consumedRes: any = {
        id: 'res-consumed-1',
        orderId: 'ord-pending-2',
        status: ReservationStatus.CONSUMED, // Ya consumida
        quantity: 1,
        expiresAt: pastDate,
      };

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            setOnLocked: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            getMany: jest
              .fn()
              .mockResolvedValue([deliveredLinkedRes, consumedRes]),
          }),
          findOne: jest.fn().mockImplementation((cls: any, opts: any) => {
            if (cls === Order && opts?.where?.id === 'ord-del-1') {
              return Promise.resolve({
                id: 'ord-del-1',
                status: OrderStatus.DELIVERED,
              });
            }
            return Promise.resolve({
              id: 'ord-pending-2',
              status: OrderStatus.PENDING,
            });
          }),
          save: jest
            .fn()
            .mockImplementation((cls: any, e: any) =>
              Promise.resolve(e || cls),
            ),
        };
        return cb(fakeTx);
      });

      const result = await service.expireAbandonedReservations({ now });

      expect(result.expiredCount).toBe(0);
      expect(result.skippedCount).toBe(2);
      expect(deliveredLinkedRes.status).toBe(ReservationStatus.ACTIVE);
      expect(consumedRes.status).toBe(ReservationStatus.CONSUMED);
    });

    it('debe responder de forma estrictamente idempotente ante ejecuciones repetidas', async () => {
      const now = new Date('2026-10-27T12:00:00Z');

      let queryResults = [
        {
          id: 'res-rep-1',
          orderId: 'ord-1',
          status: ReservationStatus.ACTIVE,
          quantity: 1,
          expiresAt: new Date('2026-10-27T10:00:00Z'),
          inventoryId: 'inv-1',
        },
      ];

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            setOnLocked: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            getMany: jest.fn().mockImplementation(() => {
              const res = [...queryResults];
              queryResults = []; // En la segunda llamada no hay candidatos
              return Promise.resolve(res);
            }),
          }),
          findOne: jest
            .fn()
            .mockResolvedValue({ id: 'ord-1', status: OrderStatus.PENDING }),
          save: jest
            .fn()
            .mockImplementation((cls: any, e: any) =>
              Promise.resolve(e || cls),
            ),
        };
        return cb(fakeTx);
      });

      const firstRun = await service.expireAbandonedReservations({ now });
      const secondRun = await service.expireAbandonedReservations({ now });

      expect(firstRun.expiredCount).toBe(1);
      expect(secondRun.expiredCount).toBe(0);
      expect(secondRun.evaluatedCount).toBe(0);
    });
  });

  describe('Fase GREEN & REFACTOR: Concurrencia con SKIP LOCKED entre múltiples workers', () => {
    it('debe distribuir o procesar de forma no bloqueante lotes con SKIP LOCKED ante llamadas simultáneas (Promise.all)', async () => {
      const now = new Date('2026-10-27T12:00:00Z');

      const batch1Res = {
        id: 'res-worker-1',
        orderId: 'ord-1',
        status: ReservationStatus.ACTIVE,
        quantity: 1,
        expiresAt: new Date('2026-10-27T10:00:00Z'),
        inventoryId: 'inv-1',
      };

      const batch2Res = {
        id: 'res-worker-2',
        orderId: 'ord-2',
        status: ReservationStatus.ACTIVE,
        quantity: 2,
        expiresAt: new Date('2026-10-27T10:00:00Z'),
        inventoryId: 'inv-1',
      };

      let workerCalls = 0;

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        workerCalls++;
        const currentBatch = workerCalls === 1 ? [batch1Res] : [batch2Res];

        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            setOnLocked: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            getMany: jest.fn().mockResolvedValue(currentBatch),
          }),
          findOne: jest
            .fn()
            .mockResolvedValue({ id: 'ord-any', status: OrderStatus.PENDING }),
          save: jest
            .fn()
            .mockImplementation((cls: any, e: any) =>
              Promise.resolve(e || cls),
            ),
        };
        return cb(fakeTx);
      });

      const [worker1Result, worker2Result] = await Promise.all([
        service.expireAbandonedReservations({ now, batchSize: 1 }),
        service.expireAbandonedReservations({ now, batchSize: 1 }),
      ]);

      expect(worker1Result.expiredCount).toBe(1);
      expect(worker2Result.expiredCount).toBe(1);
      expect(batch1Res.status).toBe(ReservationStatus.EXPIRED);
      expect(batch2Res.status).toBe(ReservationStatus.EXPIRED);
    });

    it('BE-WOMPI-16: debe excluir reservas WOMPI cuyo pago esté APPROVED o con intento UNKNOWN / en conciliación activa', async () => {
      const now = new Date('2026-10-27T12:00:00Z');
      const resUnknown = {
        id: 'res-wmp-unk',
        orderId: 'ord-wmp-unk',
        status: ReservationStatus.ACTIVE,
        quantity: 1,
        expiresAt: new Date('2026-10-27T10:00:00Z'),
        inventoryId: 'inv-1',
      };

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            setOnLocked: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            getMany: jest.fn().mockResolvedValue([resUnknown]),
          }),
          findOne: jest.fn().mockImplementation((cls: any) => {
            if (cls === Order) {
              return Promise.resolve({
                id: 'ord-wmp-unk',
                status: OrderStatus.NEW,
              });
            }
            if (cls === Payment) {
              return Promise.resolve({
                id: 'pay-wmp-unk',
                orderId: 'ord-wmp-unk',
                paymentMethod: PaymentMethod.WOMPI,
                status: PaymentStatus.PENDING,
              });
            }
            return Promise.resolve(null);
          }),
          find: jest.fn().mockImplementation((cls: any) => {
            if (cls === PaymentAttempt) {
              return Promise.resolve([
                {
                  id: 'att-wmp-unk',
                  paymentId: 'pay-wmp-unk',
                  status: PaymentAttemptStatus.UNKNOWN,
                  nextReconcileAt: new Date('2026-10-27T12:05:00Z'),
                },
              ]);
            }
            return Promise.resolve([]);
          }),
          save: jest.fn(),
        };
        return cb(fakeTx);
      });

      const result = await service.expireAbandonedReservations({ now });
      expect(result.evaluatedCount).toBe(1);
      expect(result.skippedCount).toBe(1);
      expect(result.expiredCount).toBe(0);
      expect(resUnknown.status).toBe(ReservationStatus.ACTIVE);
    });
  });
});
