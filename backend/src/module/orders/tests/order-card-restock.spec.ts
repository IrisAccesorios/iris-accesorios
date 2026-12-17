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
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { InventoryDetail } from '../../inventory/entities/inventory-detail.entity';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { MovementType } from '../../inventory/enums/movement-type.enum';
import { MovementChannel } from '../../inventory/enums/movement-channel.enum';
import { InventoryAvailabilityService } from '../../inventory/services/inventory-availability.service';

describe('OrdersService - BE-FIX-INV-08: Restitución física e idempotente de stock para órdenes CARD canceladas', () => {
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
      publishAvailabilityUpdated: jest.fn(),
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

  describe('Fase RED: Pruebas unitarias de restockCardOrder', () => {
    it('debe lanzar 404 NotFoundException si la orden a restituir no existe', async () => {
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
        service.restockCardOrder('00000000-0000-4000-8000-000000000000'),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe rechazar con 400 BadRequestException si la orden con tarjeta no tiene movimientos OUT previos', async () => {
      const order = {
        id: 'ord-card-no-out',
        orderNumber: 'ORDNOOUT',
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.CARD,
        items: [],
      };

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Order) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                leftJoinAndSelect: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(order),
              };
            }
            if (cls === InventoryMovement) {
              return {
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getMany: jest.fn().mockResolvedValue([]), // No OUT movements found!
              };
            }
            return {
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            };
          }),
          findOne: jest.fn().mockImplementation((cls: any) => {
            if (cls === Order) return Promise.resolve(order);
            return Promise.resolve(null);
          }),
        };
        return cb(fakeTx);
      });

      await expect(service.restockCardOrder('ord-card-no-out')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('debe restituir exitosamente el stock físico y registrar movimiento IN referenciando al OUT original', async () => {
      const orderId = 'ord-card-success-1';
      const order = {
        id: orderId,
        orderNumber: 'ORDCARD1',
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.CARD,
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            productVariantId: 'var-1',
            quantity: 3,
          },
        ],
      };

      const outMovement: any = {
        id: 'mov-out-uuid-1',
        type: MovementType.OUT,
        quantity: 3,
        stockBefore: 10,
        stockAfter: 7,
        referenceId: orderId,
        productId: 'prod-1',
        inventoryDetailId: 'detail-uuid-1',
      };

      const detail: any = {
        id: 'detail-uuid-1',
        inventoryId: 'inv-uuid-1',
        stock: 7,
        minStock: 2,
      };

      const inventory: any = {
        id: 'inv-uuid-1',
        stock: 7,
      };

      let createdMovement: any = null;

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Order) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                leftJoinAndSelect: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(order),
              };
            }
            if (cls === InventoryMovement) {
              return {
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getMany: jest.fn().mockResolvedValue([outMovement]),
              };
            }
            if (cls === InventoryDetail) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(detail),
              };
            }
            if (cls === Inventory) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(inventory),
              };
            }
            return {
              where: jest.fn().mockReturnThis(),
              andWhere: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
              getMany: jest.fn().mockResolvedValue([]),
              set: jest.fn().mockReturnThis(),
              execute: jest.fn().mockResolvedValue({ affected: 1 }),
            };
          }),
          findOne: jest.fn().mockImplementation((cls: any, opts: any) => {
            if (cls === Order) return Promise.resolve(order);
            if (cls === InventoryMovement) {
              // Verifica si existe compensatorio previo: false
              return Promise.resolve(null);
            }
            if (cls === InventoryDetail) return Promise.resolve(detail);
            if (cls === Inventory) return Promise.resolve(inventory);
            return Promise.resolve(null);
          }),
          find: jest.fn().mockImplementation((cls: any) => {
            if (cls === InventoryDetail) return Promise.resolve([detail]);
            return Promise.resolve([]);
          }),
          create: jest.fn().mockImplementation((cls: any, data: any) => {
            if (cls === InventoryMovement) {
              createdMovement = { id: 'mov-in-uuid-1', ...data };
              return createdMovement;
            }
            return { ...data };
          }),
          save: jest
            .fn()
            .mockImplementation((cls: any, entity: any) =>
              Promise.resolve(entity || cls),
            ),
        };
        return cb(fakeTx);
      });

      const result = await service.restockCardOrder(orderId);

      expect(result.restockedCount).toBe(1);
      expect(result.restockedQuantity).toBe(3);
      // El stock físico debe haberse incrementado: 7 + 3 = 10
      expect(detail.stock).toBe(10);
      expect(createdMovement).toBeDefined();
      expect(createdMovement.type).toBe(MovementType.IN);
      expect(createdMovement.quantity).toBe(3);
      // Enlace inmutable con el movimiento OUT original
      expect(createdMovement.referenceId).toBe(outMovement.id);
      expect(createdMovement.notes).toContain('CANCEL_CARD_ORDER');
    });

    it('debe responder de forma estrictamente idempotente ante reintentos sin duplicar incrementos ni movimientos', async () => {
      const orderId = 'ord-card-idemp-1';
      const order = {
        id: orderId,
        orderNumber: 'ORDIDEMP1',
        status: OrderStatus.CANCELLED,
        paymentMethod: PaymentMethod.CARD,
        items: [{ id: 'item-1', productId: 'prod-1', quantity: 2 }],
      };

      const outMovement: any = {
        id: 'mov-out-uuid-2',
        type: MovementType.OUT,
        quantity: 2,
        referenceId: orderId,
        inventoryDetailId: 'detail-uuid-2',
      };

      const existingCompensatoryMovement: any = {
        id: 'mov-in-uuid-2',
        type: MovementType.IN,
        referenceId: 'mov-out-uuid-2',
        notes: 'CANCEL_CARD_ORDER',
        quantity: 2,
      };

      const detail: any = {
        id: 'detail-uuid-2',
        stock: 10, // Ya incrementado previamente
      };

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Order) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                leftJoinAndSelect: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(order),
              };
            }
            if (cls === InventoryMovement) {
              return {
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getMany: jest.fn().mockResolvedValue([outMovement]),
              };
            }
            return {
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
              getMany: jest.fn().mockResolvedValue([]),
            };
          }),
          findOne: jest.fn().mockImplementation((cls: any, opts: any) => {
            if (cls === Order) return Promise.resolve(order);
            if (cls === InventoryMovement) {
              // YA EXISTE movimiento compensatorio
              return Promise.resolve(existingCompensatoryMovement);
            }
            if (cls === InventoryDetail) return Promise.resolve(detail);
            return Promise.resolve(null);
          }),
          save: jest
            .fn()
            .mockImplementation((cls: any, entity: any) =>
              Promise.resolve(entity || cls),
            ),
          create: jest.fn(),
        };
        return cb(fakeTx);
      });

      const result = await service.restockCardOrder(orderId);

      expect(result.restockedCount).toBe(0);
      expect(result.restockedQuantity).toBe(0);
      expect(result.alreadyRestocked).toBe(true);
      // El stock físico debe preservarse intacto sin doble incremento
      expect(detail.stock).toBe(10);
    });

    it('debe rechazar con 409 ConflictException si la orden ya fue entregada (DELIVERED)', async () => {
      const deliveredOrder = {
        id: 'ord-card-delivered',
        orderNumber: 'ORDCARDDEL',
        status: OrderStatus.DELIVERED,
        paymentMethod: PaymentMethod.CARD,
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
        service.restockCardOrder('ord-card-delivered'),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Fase GREEN & REFACTOR: Concurrencia e Integración Transaccional', () => {
    it('debe adquirir bloqueo pesimista y evitar dobles restituciones ante llamadas simultáneas (Promise.all)', async () => {
      const orderId = 'ord-card-race-1';
      const order = {
        id: orderId,
        orderNumber: 'ORDCARDRACE',
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.CARD,
        items: [{ id: 'item-1', productId: 'prod-1', quantity: 2 }],
      };

      const outMovement: any = {
        id: 'mov-out-race-1',
        type: MovementType.OUT,
        quantity: 2,
        referenceId: orderId,
        inventoryDetailId: 'detail-race-1',
      };

      const detail: any = {
        id: 'detail-race-1',
        inventoryId: 'inv-race-1',
        stock: 5,
      };

      let existingCompensatory: any = null;
      let timesRestocked = 0;
      let lockQueue = Promise.resolve();

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const next = lockQueue.then(async () => {
          const fakeTx: any = {
            createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
              if (cls === Order) {
                return {
                  setLock: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  leftJoinAndSelect: jest.fn().mockReturnThis(),
                  getOne: jest.fn().mockResolvedValue(order),
                };
              }
              if (cls === InventoryMovement) {
                return {
                  where: jest.fn().mockReturnThis(),
                  andWhere: jest.fn().mockReturnThis(),
                  getMany: jest.fn().mockResolvedValue([outMovement]),
                };
              }
              if (cls === InventoryDetail) {
                return {
                  setLock: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  getOne: jest.fn().mockResolvedValue(detail),
                };
              }
              if (cls === Inventory) {
                return {
                  setLock: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  andWhere: jest.fn().mockReturnThis(),
                  getOne: jest.fn().mockResolvedValue({
                    id: 'inv-race-1',
                    stock: detail.stock,
                  }),
                };
              }
              return {
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(null),
                getMany: jest.fn().mockResolvedValue([]),
                set: jest.fn().mockReturnThis(),
                execute: jest.fn().mockResolvedValue({ affected: 1 }),
              };
            }),
            findOne: jest.fn().mockImplementation((cls: any) => {
              if (cls === Order) return Promise.resolve(order);
              if (cls === InventoryMovement) {
                return Promise.resolve(existingCompensatory);
              }
              if (cls === InventoryDetail) return Promise.resolve(detail);
              return Promise.resolve(null);
            }),
            find: jest.fn().mockImplementation((cls: any) => {
              if (cls === InventoryDetail) return Promise.resolve([detail]);
              return Promise.resolve([]);
            }),
            create: jest.fn().mockImplementation((cls: any, data: any) => {
              if (cls === InventoryMovement) {
                const mov = { id: 'mov-in-race-1', ...data };
                existingCompensatory = mov;
                timesRestocked++;
                return mov;
              }
              return { ...data };
            }),
            save: jest
              .fn()
              .mockImplementation((cls: any, entity: any) =>
                Promise.resolve(entity || cls),
              ),
          };
          return cb(fakeTx);
        });
        lockQueue = next.catch(() => {});
        return next;
      });

      const [res1, res2] = await Promise.all([
        service.restockCardOrder(orderId),
        service.restockCardOrder(orderId),
      ]);

      expect(timesRestocked).toBe(1);
      expect(res1.restockedCount + res2.restockedCount).toBe(1);
      expect(detail.stock).toBe(7); // 5 + 2 = 7 exactamente una sola vez
    });
  });
});
