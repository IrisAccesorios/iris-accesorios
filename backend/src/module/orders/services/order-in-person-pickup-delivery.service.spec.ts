import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { OrdersService } from '../orders.service';
import { Order } from '../entities/order.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { OrderStatusHistory } from '../entities/order-status-history.entity';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { OrderEventsPublisherService } from './order-events-publisher.service';
import { InventoryEventsPublisherService } from '../../inventory/services/inventory-events-publisher.service';
import { Branch } from '../../branches/entities/branch.entity';
import { Product } from '../../products/entities/product.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { GuestCustomer } from '../entities/guest-customer.entity';
import { CustomerAddress } from '../../customers/entities/customer-address.entity';
import { CheckoutIdempotency } from '../entities/checkout-idempotency.entity';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { InventoryDetail } from '../../inventory/entities/inventory-detail.entity';
import { InventoryReservation } from '../../inventory/entities/inventory-reservation.entity';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { User } from '../../users/entities/user.entity';
import { ReservationStatus } from '../../inventory/enums/reservation-status.enum';
import { MovementType } from '../../inventory/enums/movement-type.enum';
import { MovementChannel } from '../../inventory/enums/movement-channel.enum';

describe('OrdersService', () => {
  let service: OrdersService;
  let mockOrderRepository: any;
  let mockEventsPublisher: any;

  beforeEach(async () => {
    mockOrderRepository = {
      manager: {
        transaction: jest.fn(),
      },
    };

    mockEventsPublisher = {
      publishOrderStatusChanged: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        {
          provide: getRepositoryToken(Order),
          useValue: mockOrderRepository,
        },
        {
          provide: getRepositoryToken(Branch),
          useValue: {},
        },
        {
          provide: getRepositoryToken(Product),
          useValue: {},
        },
        {
          provide: getRepositoryToken(Customer),
          useValue: {},
        },
        {
          provide: getRepositoryToken(GuestCustomer),
          useValue: {},
        },
        {
          provide: getRepositoryToken(CustomerAddress),
          useValue: {},
        },
        {
          provide: getRepositoryToken(CheckoutIdempotency),
          useValue: {},
        },
        {
          provide: getRepositoryToken(Inventory),
          useValue: {},
        },
        {
          provide: getRepositoryToken(InventoryReservation),
          useValue: {},
        },
        {
          provide: getRepositoryToken(InventoryMovement),
          useValue: {},
        },
        {
          provide: getRepositoryToken(ProductVariantConfig),
          useValue: {},
        },
        {
          provide: getRepositoryToken(User),
          useValue: {},
        },
        {
          provide: OrderEventsPublisherService,
          useValue: mockEventsPublisher,
        },
        {
          provide: InventoryEventsPublisherService,
          useValue: { publishStockChanged: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  const createFakeTx = (overrides: Record<string, any> = {}) => {
    const savedEntities: any[] = [];
    return {
      savedEntities,
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((cls: any, data: any) => data),
      save: jest.fn().mockImplementation(async (cls: any, entity: any) => {
        savedEntities.push({ cls, entity });
        return entity;
      }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn().mockImplementation(() => ({
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
        getMany: jest.fn().mockResolvedValue([]),
      })),
      find: jest.fn().mockResolvedValue([]),
      ...overrides,
    };
  };

  describe('Control de Entrega Presencial en Mostrador', () => {
    it('debe completar la entrega presencial con confirmacion de pago en mostrador y consumo de reserva', async () => {
      const orderId = 'ord-pickup-1';
      const orderNumber = 'RET12345';
      const branchId = 'branch-central-uuid';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-1',
        delivery: { branchId },
        items: [{ id: 'item-uuid-1', quantity: 2 }],
      };

      const existingPayment: any = {
        id: 'pay-uuid-1',
        orderId,
        status: PaymentStatus.PENDING,
        amount: '50.00',
      };

      const existingReservation: any = {
        id: 'res-uuid-1',
        orderId,
        inventoryId: 'inv-uuid-1',
        inventoryDetailId: 'inv-det-uuid-1',
        quantity: 2,
        productId: 'prod-uuid-1',
        status: ReservationStatus.ACTIVE,
      };

      const existingInventory: any = {
        id: 'inv-uuid-1',
        stock: 10,
        reserved: 2,
      };

      const existingInventoryDetail: any = {
        id: 'inv-det-uuid-1',
        stock: 10,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any, opts: any) => {
          if (cls === Order) return existingOrder;
          if (cls === Payment) return existingPayment;
          if (cls === Inventory) return existingInventory;
          if (cls === InventoryDetail) return existingInventoryDetail;
          return null;
        }),
        createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
          if (cls === InventoryReservation) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              orderBy: jest.fn().mockReturnThis(),
              getMany: jest.fn().mockResolvedValue([existingReservation]),
            };
          }
          if (cls === Inventory) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(existingInventory),
            };
          }
          if (cls === InventoryDetail) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(existingInventoryDetail),
            };
          }
          return {
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(null),
            getMany: jest.fn().mockResolvedValue([]),
          };
        }),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const cashierActor = {
        id: 'cashier-uuid-1',
        roles: ['CAJERO'],
        branchId,
      };

      const result = await service.updateStatusByOrderNumber(
        orderNumber,
        {
          status: OrderStatus.DELIVERED,
          confirmPayment: true,
          paymentReference: 'REC-STORE-9988',
          pickupVerificationCode: 'RET-4412',
          documentTypePresented: 'DUI',
        },
        cashierActor,
      );

      expect(result.status).toBe(OrderStatus.DELIVERED);
      expect(existingPayment.status).toBe(PaymentStatus.APPROVED);
      expect(existingPayment.externalReference).toBe('REC-STORE-9988');
      expect(existingReservation.status).toBe(ReservationStatus.CONSUMED);
      expect(existingInventory.reserved).toBe(0);
      expect(existingInventory.stock).toBe(8);
      expect(existingInventoryDetail.stock).toBe(8);

      const movements = fakeTx.savedEntities.filter(
        (e: any) => e.cls === InventoryMovement,
      );
      expect(movements.length).toBe(1);
      expect(movements[0].entity.type).toBe(MovementType.OUT);
      expect(movements[0].entity.channel).toBe(MovementChannel.TIENDA_FISICA);
      expect(movements[0].entity.quantity).toBe(2);

      const auditEntries = fakeTx.savedEntities.filter(
        (e: any) => e.cls === OrderStatusHistory,
      );
      expect(auditEntries.length).toBe(1);
      expect(auditEntries[0].entity.changedById).toBe('cashier-uuid-1');
      expect(auditEntries[0].entity.notes).toContain('Código retiro: RET-4412');
      expect(auditEntries[0].entity.notes).toContain('Documento cotejado: DUI');
      expect(auditEntries[0].entity.notes).toContain(
        'Ref. Pago: REC-STORE-9988',
      );

      expect(
        mockEventsPublisher.publishOrderStatusChanged,
      ).toHaveBeenCalledTimes(1);
    });

    it('debe completar la entrega presencial cuando el pago ya estaba previamente aprobado', async () => {
      const orderId = 'ord-pickup-prepaid';
      const orderNumber = 'PRE98765';
      const branchId = 'branch-central-uuid';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-2',
        delivery: { branchId },
        items: [{ id: 'item-uuid-2', quantity: 1 }],
      };

      const existingPayment: any = {
        id: 'pay-uuid-prepaid',
        orderId,
        status: PaymentStatus.APPROVED,
        amount: '35.00',
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          if (cls === Payment) return existingPayment;
          return null;
        }),
        createQueryBuilder: jest.fn().mockImplementation(() => ({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([]),
          getOne: jest.fn().mockResolvedValue(null),
        })),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const cashierActor = {
        id: 'cashier-uuid-2',
        roles: ['CAJERO'],
        branchId,
      };

      const result = await service.updateStatusByOrderNumber(
        orderNumber,
        {
          status: OrderStatus.DELIVERED,
          pickupVerificationCode: 'VERIF-PREPAID',
        },
        cashierActor,
      );

      expect(result.status).toBe(OrderStatus.DELIVERED);
      expect(existingPayment.status).toBe(PaymentStatus.APPROVED);
      expect(
        mockEventsPublisher.publishOrderStatusChanged,
      ).toHaveBeenCalledTimes(1);
    });

    it('debe rechazar con BadRequestException si el codigo de orden esta vacio', async () => {
      await expect(
        service.updateStatusByOrderNumber('', {
          status: OrderStatus.DELIVERED,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con BadRequestException si el pago esta PENDING y no se confirma en mostrador', async () => {
      const orderId = 'ord-unpaid';
      const orderNumber = 'UNP11223';
      const branchId = 'branch-central-uuid';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-3',
        delivery: { branchId },
      };

      const existingPayment: any = {
        id: 'pay-pending',
        orderId,
        status: PaymentStatus.PENDING,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          if (cls === Payment) return existingPayment;
          return null;
        }),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const cashierActor = {
        id: 'cashier-uuid-1',
        roles: ['CAJERO'],
        branchId,
      };

      await expect(
        service.updateStatusByOrderNumber(
          orderNumber,
          {
            status: OrderStatus.DELIVERED,
            confirmPayment: false,
          },
          cashierActor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con BadRequestException si el estado de pago es invalido (FAILED o CANCELLED)', async () => {
      const orderId = 'ord-failed-pay';
      const orderNumber = 'FAIL7788';
      const branchId = 'branch-central-uuid';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-4',
        delivery: { branchId },
      };

      const existingPayment: any = {
        id: 'pay-failed',
        orderId,
        status: PaymentStatus.FAILED,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          if (cls === Payment) return existingPayment;
          return null;
        }),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const cashierActor = {
        id: 'cashier-uuid-1',
        roles: ['CAJERO'],
        branchId,
      };

      await expect(
        service.updateStatusByOrderNumber(
          orderNumber,
          {
            status: OrderStatus.DELIVERED,
          },
          cashierActor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con BadRequestException si se intenta entrega parcial sin politica explicita', async () => {
      const orderId = 'ord-partial';
      const orderNumber = 'PART9988';
      const branchId = 'branch-central-uuid';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-5',
        delivery: { branchId },
        items: [
          { id: 'item-1', quantity: 3 },
          { id: 'item-2', quantity: 2 },
        ],
      };

      const existingPayment: any = {
        id: 'pay-approved',
        orderId,
        status: PaymentStatus.APPROVED,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          if (cls === Payment) return existingPayment;
          return null;
        }),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const cashierActor = {
        id: 'cashier-uuid-1',
        roles: ['CAJERO'],
        branchId,
      };

      await expect(
        service.updateStatusByOrderNumber(
          orderNumber,
          {
            status: OrderStatus.DELIVERED,
            deliveredItems: [{ orderItemId: 'item-1', quantity: 1 }],
            allowPartialDelivery: false,
          },
          cashierActor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con BadRequestException si se intenta entregar desde PENDING sin pasar por READY_FOR_PICKUP', async () => {
      const orderId = 'ord-invalid-jump';
      const orderNumber = 'JUMP1234';
      const branchId = 'branch-central-uuid';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-6',
        delivery: { branchId },
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          return null;
        }),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const cashierActor = {
        id: 'cashier-uuid-1',
        roles: ['CAJERO'],
        branchId,
      };

      await expect(
        service.updateStatusByOrderNumber(
          orderNumber,
          {
            status: OrderStatus.DELIVERED,
          },
          cashierActor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con NotFoundException si la orden no existe en la base de datos', async () => {
      const fakeTx = createFakeTx({
        findOne: jest.fn().mockResolvedValue(null),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      await expect(
        service.updateStatusByOrderNumber('NONEXIST', {
          status: OrderStatus.DELIVERED,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe rechazar con BadRequestException si la reserva de la orden ya habia sido liberada previamente', async () => {
      const orderId = 'ord-released-res';
      const orderNumber = 'REL11223';
      const branchId = 'branch-central-uuid';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-7',
        delivery: { branchId },
      };

      const existingPayment: any = {
        id: 'pay-approved',
        orderId,
        status: PaymentStatus.APPROVED,
      };

      const releasedReservation: any = {
        id: 'res-released',
        orderId,
        status: ReservationStatus.RELEASED,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          if (cls === Payment) return existingPayment;
          return null;
        }),
        createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
          if (cls === InventoryReservation) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              orderBy: jest.fn().mockReturnThis(),
              getMany: jest.fn().mockResolvedValue([releasedReservation]),
            };
          }
          return {
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            getMany: jest.fn().mockResolvedValue([]),
            getOne: jest.fn().mockResolvedValue(null),
          };
        }),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const cashierActor = {
        id: 'cashier-uuid-1',
        roles: ['CAJERO'],
        branchId,
      };

      await expect(
        service.updateStatusByOrderNumber(
          orderNumber,
          {
            status: OrderStatus.DELIVERED,
          },
          cashierActor,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe ser estrictamente idempotente y no duplicar movimientos si se confirma dos veces la entrega', async () => {
      const orderId = 'ord-already-delivered';
      const orderNumber = 'DEL12345';
      const branchId = 'branch-central-uuid';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.DELIVERED,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-8',
        delivery: { branchId },
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          return null;
        }),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const cashierActor = {
        id: 'cashier-uuid-1',
        roles: ['CAJERO'],
        branchId,
      };

      const result = await service.updateStatusByOrderNumber(
        orderNumber,
        {
          status: OrderStatus.DELIVERED,
        },
        cashierActor,
      );

      expect(result.status).toBe(OrderStatus.DELIVERED);
      expect(fakeTx.save).not.toHaveBeenCalled();
      expect(
        mockEventsPublisher.publishOrderStatusChanged,
      ).not.toHaveBeenCalled();
    });

    it('debe rechazar con ForbiddenException si el cajero pertenece a una sucursal distinta a la de retiro', async () => {
      const orderId = 'ord-branch-diff';
      const orderNumber = 'BRN44556';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-9',
        delivery: { branchId: 'branch-A-uuid' },
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          return null;
        }),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const cashierFromBranchB = {
        id: 'cashier-branch-b',
        roles: ['CAJERO'],
        branchId: 'branch-B-uuid',
      };

      await expect(
        service.updateStatusByOrderNumber(
          orderNumber,
          {
            status: OrderStatus.DELIVERED,
          },
          cashierFromBranchB,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe rechazar con ForbiddenException si un rol no autorizado intenta completar la entrega presencial', async () => {
      const orderId = 'ord-unauthorized-role';
      const orderNumber = 'ROL99887';
      const branchId = 'branch-central-uuid';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-10',
        delivery: { branchId },
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          return null;
        }),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const warehouseActor = {
        id: 'bodega-user-1',
        roles: ['BODEGA'],
        branchId,
      };

      await expect(
        service.updateStatusByOrderNumber(
          orderNumber,
          {
            status: OrderStatus.DELIVERED,
          },
          warehouseActor,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('no debe emitir notificaciones de entrega si la transaccion de persistencia falla', async () => {
      const orderId = 'ord-tx-failure';
      const orderNumber = 'TXF12345';
      const branchId = 'branch-central-uuid';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-11',
        delivery: { branchId },
      };

      const existingPayment: any = {
        id: 'pay-approved',
        orderId,
        status: PaymentStatus.APPROVED,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          if (cls === Payment) return existingPayment;
          return null;
        }),
        save: jest
          .fn()
          .mockRejectedValue(new Error('Fallo crítico de conexión SQL')),
      });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const cashierActor = {
        id: 'cashier-uuid-1',
        roles: ['CAJERO'],
        branchId,
      };

      await expect(
        service.updateStatusByOrderNumber(
          orderNumber,
          {
            status: OrderStatus.DELIVERED,
          },
          cashierActor,
        ),
      ).rejects.toThrow('Fallo crítico de conexión SQL');

      expect(
        mockEventsPublisher.publishOrderStatusChanged,
      ).not.toHaveBeenCalled();
    });
  });
});
