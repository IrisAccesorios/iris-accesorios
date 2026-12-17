import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { OrdersService } from '../orders.service';
import { Order } from '../entities/order.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { GuestCustomer } from '../entities/guest-customer.entity';
import { Branch } from '../../branches/entities/branch.entity';
import { Product } from '../../products/entities/product.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { CheckoutIdempotency } from '../entities/checkout-idempotency.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { InventoryDetail } from '../../inventory/entities/inventory-detail.entity';
import { InventoryReservation } from '../../inventory/entities/inventory-reservation.entity';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { ReservationStatus } from '../../inventory/enums/reservation-status.enum';
import { MovementType } from '../../inventory/enums/movement-type.enum';
import { Payment } from '../../payments/entities/payment.entity';
import { InventoryAvailabilityService } from '../../inventory/services/inventory-availability.service';

describe('OrdersService - BE-FIX-INV-05: Liberar reservas al cancelar retiro', () => {
  let service: OrdersService;
  let mockOrderRepo: any;
  let mockInventoryAvailabilityService: any;

  beforeEach(async () => {
    mockOrderRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((e) => Promise.resolve(e)),
      manager: {
        transaction: jest.fn(),
        findOne: jest.fn(),
        save: jest
          .fn()
          .mockImplementation((cls, e) => Promise.resolve(e || cls)),
        create: jest.fn().mockImplementation((cls, dto) => ({ ...dto })),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
      },
    };

    mockInventoryAvailabilityService = {
      releaseReservation: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: getRepositoryToken(Order), useValue: mockOrderRepo },
        { provide: getRepositoryToken(Customer), useValue: {} },
        { provide: getRepositoryToken(GuestCustomer), useValue: {} },
        { provide: getRepositoryToken(Branch), useValue: {} },
        { provide: getRepositoryToken(Product), useValue: {} },
        { provide: getRepositoryToken(ProductVariantConfig), useValue: {} },
        { provide: getRepositoryToken(CheckoutIdempotency), useValue: {} },
        {
          provide: InventoryAvailabilityService,
          useValue: mockInventoryAvailabilityService,
        },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  describe('Fase RED: Pruebas unitarias de liberación de reservas al cancelar retiro', () => {
    it('debe rechazar con 404 NotFoundException si el pedido a cancelar no existe', async () => {
      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            leftJoinAndSelect: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(null),
          }),
          findOne: jest.fn().mockResolvedValue(null),
        };
        return cb(fakeTx);
      });

      await expect(
        service.cancelStorePickupOrder('non-existent-order-id'),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe rechazar con 409 ConflictException si el pedido ya fue entregado (DELIVERED)', async () => {
      const deliveredOrder = {
        id: 'ord-delivered-1',
        orderNumber: 'ORDDEL01',
        status: OrderStatus.DELIVERED,
        deliveryMethod: DeliveryMethod.PICKUP,
      };

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            leftJoinAndSelect: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(deliveredOrder),
          }),
          findOne: jest.fn().mockResolvedValue(deliveredOrder),
        };
        return cb(fakeTx);
      });

      await expect(
        service.cancelStorePickupOrder('ord-delivered-1'),
      ).rejects.toThrow(ConflictException);
    });

    it('debe rechazar con 409 ConflictException si se intenta cancelar una orden con reservas en status CONSUMED', async () => {
      const pickupOrder = {
        id: 'ord-ready-1',
        orderNumber: 'ORDRED01',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
      };

      const consumedReservation = {
        id: 'res-consumed-1',
        orderId: 'ord-ready-1',
        status: ReservationStatus.CONSUMED,
        quantity: 2,
        inventoryId: 'inv-1',
      };

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Order) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                leftJoinAndSelect: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(pickupOrder),
              };
            }
            if (cls === InventoryReservation) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                orderBy: jest.fn().mockReturnThis(),
                getMany: jest.fn().mockResolvedValue([consumedReservation]),
              };
            }
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            };
          }),
        };
        return cb(fakeTx);
      });

      await expect(
        service.cancelStorePickupOrder('ord-ready-1'),
      ).rejects.toThrow(ConflictException);
    });

    it('debe cancelar exitosamente: orden a CANCELLED, reservas a RELEASED, decrementar reserved y emitir movimiento IN', async () => {
      const pickupOrder: any = {
        id: 'ord-cancel-ok',
        orderNumber: 'ORDCNL01',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
      };

      const activeReservation: any = {
        id: 'res-active-1',
        orderId: 'ord-cancel-ok',
        productId: 'prod-1',
        status: ReservationStatus.ACTIVE,
        quantity: 2,
        inventoryId: 'inv-1',
      };

      const inventoryEntity: any = {
        id: 'inv-1',
        stock: 10,
        reserved: 5,
      };

      const savedEntities: any[] = [];
      const createdMovements: any[] = [];

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Order) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                leftJoinAndSelect: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(pickupOrder),
              };
            }
            if (cls === InventoryReservation) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                orderBy: jest.fn().mockReturnThis(),
                getMany: jest.fn().mockResolvedValue([activeReservation]),
              };
            }
            if (cls === Inventory) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(inventoryEntity),
              };
            }
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            };
          }),
          save: jest.fn().mockImplementation((cls: any, e: any) => {
            const ent = e || cls;
            savedEntities.push(ent);
            return Promise.resolve(ent);
          }),
          create: jest.fn().mockImplementation((cls: any, dto: any) => {
            if (cls === InventoryMovement) {
              createdMovements.push(dto);
            }
            return dto;
          }),
          update: jest.fn().mockResolvedValue({ affected: 1 }),
        };
        return cb(fakeTx);
      });

      const cancelledOrder =
        await service.cancelStorePickupOrder('ord-cancel-ok');

      expect(cancelledOrder.status).toBe(OrderStatus.CANCELLED);
      expect(activeReservation.status).toBe(ReservationStatus.RELEASED);
      // Validación de límites numéricos: reserved decrementa exactamente en 2 (5 - 2 = 3)
      expect(inventoryEntity.reserved).toBe(3);

      // Movimiento Kardex de tipo IN
      expect(createdMovements.length).toBe(1);
      expect(createdMovements[0].type).toBe(MovementType.IN);
      expect(createdMovements[0].quantity).toBe(2);
      expect(createdMovements[0].referenceId).toBe('ord-cancel-ok');
    });

    it('debe garantizar límites numéricos impidiendo que reserved quede en negativo (Math.max(0, ...))', async () => {
      const pickupOrder: any = {
        id: 'ord-limit-test',
        orderNumber: 'ORDLIM01',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
      };

      const activeReservation: any = {
        id: 'res-limit-1',
        orderId: 'ord-limit-test',
        productId: 'prod-1',
        status: ReservationStatus.ACTIVE,
        quantity: 5,
        inventoryId: 'inv-limit-1',
      };

      const inventoryEntity: any = {
        id: 'inv-limit-1',
        stock: 10,
        reserved: 2, // reserved menor que quantity (desfase histórico)
      };

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Order) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                leftJoinAndSelect: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(pickupOrder),
              };
            }
            if (cls === InventoryReservation) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                orderBy: jest.fn().mockReturnThis(),
                getMany: jest.fn().mockResolvedValue([activeReservation]),
              };
            }
            if (cls === Inventory) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(inventoryEntity),
              };
            }
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            };
          }),
          save: jest
            .fn()
            .mockImplementation((cls: any, e: any) =>
              Promise.resolve(e || cls),
            ),
          create: jest.fn().mockImplementation((cls: any, dto: any) => dto),
          update: jest.fn().mockResolvedValue({ affected: 1 }),
        };
        return cb(fakeTx);
      });

      await service.cancelStorePickupOrder('ord-limit-test');

      // Math.max(0, 2 - 5) debe ser 0, jamás negativo
      expect(inventoryEntity.reserved).toBe(0);
    });

    it('debe responder de forma estrictamente idempotente ante cancelaciones consecutivas o repetidas', async () => {
      const alreadyCancelledOrder: any = {
        id: 'ord-cancelled-1',
        orderNumber: 'ORDCNL99',
        status: OrderStatus.CANCELLED,
        deliveryMethod: DeliveryMethod.PICKUP,
      };

      const saveCalls: any[] = [];

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            leftJoinAndSelect: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(alreadyCancelledOrder),
          }),
          save: jest.fn().mockImplementation((cls: any, e: any) => {
            saveCalls.push(e || cls);
            return Promise.resolve(e || cls);
          }),
          update: jest.fn().mockResolvedValue({ affected: 0 }),
        };
        return cb(fakeTx);
      });

      const res1 = await service.cancelStorePickupOrder('ord-cancelled-1');
      const res2 = await service.cancelStorePickupOrder('ord-cancelled-1');

      expect(res1.status).toBe(OrderStatus.CANCELLED);
      expect(res2.status).toBe(OrderStatus.CANCELLED);
      expect(saveCalls.length).toBe(0); // Cero escrituras adicionales
    });
  });

  describe('Fase GREEN & REFACTOR: Concurrencia de cancelaciones (Promise.all)', () => {
    it('debe permitir solo una liberación de stock reservado ante cancelaciones concurrentes', async () => {
      let currentReserved = 3;
      let reservationStatus = ReservationStatus.ACTIVE;
      let orderStatus = OrderStatus.READY_FOR_PICKUP;
      const recordedMovements: any[] = [];

      const mutableOrder: any = {
        id: 'ord-race-cancel',
        orderNumber: 'ORDRAC99',
        get status() {
          return orderStatus;
        },
        set status(s: OrderStatus) {
          orderStatus = s;
        },
        deliveryMethod: DeliveryMethod.PICKUP,
      };

      const mutableRes: any = {
        id: 'res-race-cancel',
        orderId: 'ord-race-cancel',
        productId: 'prod-1',
        quantity: 3,
        inventoryId: 'inv-race-cancel',
        get status() {
          return reservationStatus;
        },
        set status(s: ReservationStatus) {
          reservationStatus = s;
        },
      };

      const mutableInv: any = {
        id: 'inv-race-cancel',
        stock: 10,
        get reserved() {
          return currentReserved;
        },
        set reserved(val: number) {
          currentReserved = val;
        },
      };

      let lockQueue = Promise.resolve();

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) => {
        const executeInOrder = lockQueue.then(async () => {
          const fakeTx: any = {
            createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
              if (cls === Order) {
                return {
                  setLock: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  leftJoinAndSelect: jest.fn().mockReturnThis(),
                  getOne: jest.fn().mockResolvedValue(mutableOrder),
                };
              }
              if (cls === InventoryReservation) {
                return {
                  setLock: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  orderBy: jest.fn().mockReturnThis(),
                  getMany: jest.fn().mockResolvedValue([mutableRes]),
                };
              }
              if (cls === Inventory) {
                return {
                  setLock: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  getOne: jest.fn().mockResolvedValue(mutableInv),
                };
              }
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(null),
              };
            }),
            save: jest.fn().mockImplementation((cls: any, e: any) => {
              const entity = e || cls;
              if (entity.orderNumber) mutableOrder.status = entity.status;
              if (entity.inventoryId) mutableRes.status = entity.status;
              return Promise.resolve(entity);
            }),
            create: jest.fn().mockImplementation((cls: any, dto: any) => {
              if (cls === InventoryMovement) {
                recordedMovements.push(dto);
              }
              return dto;
            }),
            update: jest.fn().mockResolvedValue({ affected: 1 }),
          };
          return await cb(fakeTx);
        });

        lockQueue = executeInOrder.catch(() => {});
        return executeInOrder;
      });

      const [res1, res2] = await Promise.all([
        service.cancelStorePickupOrder('ord-race-cancel'),
        service.cancelStorePickupOrder('ord-race-cancel'),
      ]);

      expect(res1.status).toBe(OrderStatus.CANCELLED);
      expect(res2.status).toBe(OrderStatus.CANCELLED);
      // El contador reserved debe decrementar exactamente una vez: 3 - 3 = 0 (no negativo)
      expect(currentReserved).toBe(0);
      expect(reservationStatus).toBe(ReservationStatus.RELEASED);
      // Solo un movimiento IN registrado
      expect(recordedMovements.length).toBe(1);
      expect(recordedMovements[0].type).toBe(MovementType.IN);
    });
  });
});
