import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  NotFoundException,
  BadRequestException,
  UnprocessableEntityException,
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
import { MovementChannel } from '../../inventory/enums/movement-channel.enum';

describe('OrdersService - BE-FIX-INV-04: Consumo Atómico e Idempotente de Reservas en Retiro en Tienda', () => {
  let service: OrdersService;
  let mockOrderRepo: any;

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
      },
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
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  describe('Fase RED: Pruebas unitarias de consumo de reserva al completar retiro', () => {
    it('debe rechazar con 404 NotFoundException si el pedido no existe', async () => {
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
        service.completeStorePickupOrder('non-existent-order-id'),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe rechazar con 400 BadRequestException si el pedido no se encuentra en READY_FOR_PICKUP', async () => {
      const mockPendingOrder = {
        id: 'ord-pending-1',
        orderNumber: 'ORDPEND1',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.PICKUP,
        items: [{ id: 'item-1', quantity: 1 }],
      };

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            leftJoinAndSelect: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(mockPendingOrder),
          }),
          findOne: jest.fn().mockResolvedValue(mockPendingOrder),
        };
        return cb(fakeTx);
      });

      await expect(
        service.completeStorePickupOrder('ord-pending-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con 422 UnprocessableEntityException si no existen reservas activas asociadas al pedido', async () => {
      const mockOrder = {
        id: 'ord-no-res',
        orderNumber: 'ORDNORES',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        items: [{ id: 'item-1', quantity: 2 }],
      };

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Order) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                leftJoinAndSelect: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(mockOrder),
              };
            }
            if (cls === InventoryReservation) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                orderBy: jest.fn().mockReturnThis(),
                getMany: jest.fn().mockResolvedValue([]), // Sin reservas
              };
            }
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            };
          }),
          find: jest.fn().mockResolvedValue([]),
        };
        return cb(fakeTx);
      });

      await expect(
        service.completeStorePickupOrder('ord-no-res'),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('debe rechazar con 422 UnprocessableEntityException ante cantidad desfasada entre pedido y reservas', async () => {
      const mockOrder = {
        id: 'ord-mismatch',
        orderNumber: 'ORDMIS01',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        items: [{ id: 'item-1', quantity: 3 }],
      };

      const mockReservations = [
        {
          id: 'res-1',
          orderId: 'ord-mismatch',
          quantity: 1, // Desfase: el pedido solicita 3 pero la reserva es solo de 1
          status: ReservationStatus.ACTIVE,
          inventoryDetailId: 'detail-1',
          inventoryId: 'inv-1',
        },
      ];

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Order) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                leftJoinAndSelect: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(mockOrder),
              };
            }
            if (cls === InventoryReservation) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                orderBy: jest.fn().mockReturnThis(),
                getMany: jest.fn().mockResolvedValue(mockReservations),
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
        service.completeStorePickupOrder('ord-mismatch'),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('debe entregar exitosamente: cambiar estado a DELIVERED, reserva a CONSUMED, decrementar stock físico y emitir movimiento OUT', async () => {
      const mockOrder: any = {
        id: 'ord-success-1',
        orderNumber: 'ORDSUC01',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        items: [{ id: 'item-1', quantity: 2, productId: 'prod-1' }],
      };

      const mockReservation: any = {
        id: 'res-success-1',
        orderId: 'ord-success-1',
        productId: 'prod-1',
        productVariantId: 'var-1',
        inventoryDetailId: 'detail-1',
        inventoryId: 'inv-1',
        quantity: 2,
        status: ReservationStatus.ACTIVE,
      };

      const mockDetail: any = {
        id: 'detail-1',
        stock: 10,
        sku: 'SKU-01',
      };

      const mockInventory: any = {
        id: 'inv-1',
        stock: 10,
        reserved: 2,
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
                getOne: jest.fn().mockResolvedValue(mockOrder),
              };
            }
            if (cls === InventoryReservation) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                orderBy: jest.fn().mockReturnThis(),
                getMany: jest.fn().mockResolvedValue([mockReservation]),
              };
            }
            if (cls === InventoryDetail) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(mockDetail),
              };
            }
            if (cls === Inventory) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(mockInventory),
              };
            }
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            };
          }),
          save: jest.fn().mockImplementation((cls: any, entity: any) => {
            const ent = entity || cls;
            savedEntities.push(ent);
            return Promise.resolve(ent);
          }),
          create: jest.fn().mockImplementation((cls: any, dto: any) => {
            if (cls === InventoryMovement) {
              createdMovements.push(dto);
            }
            return dto;
          }),
        };
        return cb(fakeTx);
      });

      const result = await service.completeStorePickupOrder('ord-success-1');

      expect(result.status).toBe(OrderStatus.DELIVERED);
      expect(mockReservation.status).toBe(ReservationStatus.CONSUMED);
      expect(mockDetail.stock).toBe(8); // 10 - 2
      expect(mockInventory.stock).toBe(8); // 10 - 2
      expect(mockInventory.reserved).toBe(0); // 2 - 2

      // Verificar registro de auditoría Kardex tipo OUT
      expect(createdMovements.length).toBe(1);
      expect(createdMovements[0].type).toBe(MovementType.OUT);
      expect(createdMovements[0].quantity).toBe(2);
      expect(createdMovements[0].stockBefore).toBe(10);
      expect(createdMovements[0].stockAfter).toBe(8);
      expect(createdMovements[0].referenceId).toBe('ord-success-1');
      expect(createdMovements[0].channel).toBe(MovementChannel.TIENDA_FISICA);
    });

    it('debe responder de forma estrictamente idempotente ante repeticiones consecutivas de la petición', async () => {
      // Simular orden que ya se encuentra en estado DELIVERED
      const alreadyDeliveredOrder: any = {
        id: 'ord-delivered-1',
        orderNumber: 'ORDDEL01',
        status: OrderStatus.DELIVERED,
        deliveryMethod: DeliveryMethod.PICKUP,
        items: [{ id: 'item-1', quantity: 1, productId: 'prod-1' }],
      };

      const saveCalls: any[] = [];
      const createCalls: any[] = [];

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            leftJoinAndSelect: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(alreadyDeliveredOrder),
          }),
          save: jest.fn().mockImplementation((cls: any, e: any) => {
            saveCalls.push(e || cls);
            return Promise.resolve(e || cls);
          }),
          create: jest.fn().mockImplementation((cls: any, dto: any) => {
            createCalls.push(dto);
            return dto;
          }),
        };
        return cb(fakeTx);
      });

      const response1 =
        await service.completeStorePickupOrder('ord-delivered-1');
      const response2 =
        await service.completeStorePickupOrder('ord-delivered-1');

      expect(response1.status).toBe(OrderStatus.DELIVERED);
      expect(response2.status).toBe(OrderStatus.DELIVERED);
      // Garantizar que no se realizaron escrituras ni movimientos adicionales
      expect(saveCalls.length).toBe(0);
      expect(createCalls.length).toBe(0);
    });
  });

  describe('Fase GREEN & REFACTOR: Concurrencia y Consistencia en PostgreSQL', () => {
    it('debe permitir solo una deducción física ante dos confirmaciones concurrentes (Promise.all)', async () => {
      let detailStock = 10;
      let invStock = 10;
      let currentReserved = 1;
      let reservationStatus = ReservationStatus.ACTIVE;
      let orderStatus = OrderStatus.READY_FOR_PICKUP;
      const recordedMovements: any[] = [];

      const mutableOrder: any = {
        id: 'ord-race-1',
        orderNumber: 'ORDRAC01',
        get status() {
          return orderStatus;
        },
        set status(s: OrderStatus) {
          orderStatus = s;
        },
        deliveryMethod: DeliveryMethod.PICKUP,
        items: [{ id: 'item-1', quantity: 1, productId: 'prod-1' }],
      };

      const mutableRes: any = {
        id: 'res-race-1',
        orderId: 'ord-race-1',
        productId: 'prod-1',
        productVariantId: 'var-1',
        inventoryDetailId: 'detail-race-1',
        inventoryId: 'inv-race-1',
        quantity: 1,
        get status() {
          return reservationStatus;
        },
        set status(s: ReservationStatus) {
          reservationStatus = s;
        },
      };

      const mutableDetail: any = {
        id: 'detail-race-1',
        get stock() {
          return detailStock;
        },
        set stock(val: number) {
          detailStock = val;
        },
      };

      const mutableInv: any = {
        id: 'inv-race-1',
        get stock() {
          return invStock;
        },
        set stock(val: number) {
          invStock = val;
        },
        get reserved() {
          return currentReserved;
        },
        set reserved(val: number) {
          currentReserved = val;
        },
      };

      // Simulación de cola transaccional seriada por bloqueo pesimista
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
              if (cls === InventoryDetail) {
                return {
                  setLock: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  getOne: jest.fn().mockResolvedValue(mutableDetail),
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
              if (entity.status) {
                if (entity.orderNumber) mutableOrder.status = entity.status;
                if (entity.inventoryDetailId) mutableRes.status = entity.status;
              }
              return Promise.resolve(entity);
            }),
            create: jest.fn().mockImplementation((cls: any, dto: any) => {
              if (cls === InventoryMovement) {
                recordedMovements.push(dto);
              }
              return dto;
            }),
          };
          return await cb(fakeTx);
        });

        lockQueue = executeInOrder.catch(() => {});
        return executeInOrder;
      });

      // Ejecutar dos confirmaciones de entrega concurrentes sobre el mismo pedido
      const [res1, res2] = await Promise.all([
        service.completeStorePickupOrder('ord-race-1'),
        service.completeStorePickupOrder('ord-race-1'),
      ]);

      expect(res1.status).toBe(OrderStatus.DELIVERED);
      expect(res2.status).toBe(OrderStatus.DELIVERED);
      // Solo una deducción física de stock
      expect(detailStock).toBe(9); // 10 - 1
      expect(invStock).toBe(9); // 10 - 1
      expect(currentReserved).toBe(0); // 1 - 1
      expect(reservationStatus).toBe(ReservationStatus.CONSUMED);
      // Solo un movimiento Kardex emitido
      expect(recordedMovements.length).toBe(1);
      expect(recordedMovements[0].type).toBe(MovementType.OUT);
    });
  });
});
