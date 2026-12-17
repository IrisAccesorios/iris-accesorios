import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { Order } from './entities/order.entity';
import { OrderStatus } from './enums/order-status.enum';
import { DeliveryMethod } from './enums/delivery-method.enum';
import { OrderStatusHistory } from './entities/order-status-history.entity';
import { Payment } from '../payments/entities/payment.entity';
import { PaymentStatus } from '../payments/enums/payment-status.enum';
import { OrderEventsPublisherService } from './services/order-events-publisher.service';
import { InventoryEventsPublisherService } from '../inventory/services/inventory-events-publisher.service';
import { Branch } from '../branches/entities/branch.entity';
import { Product } from '../products/entities/product.entity';
import { Customer } from '../customers/entities/customer.entity';
import { GuestCustomer } from './entities/guest-customer.entity';
import { CustomerAddress } from '../customers/entities/customer-address.entity';
import { CheckoutIdempotency } from './entities/checkout-idempotency.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { InventoryReservation } from '../inventory/entities/inventory-reservation.entity';
import { InventoryMovement } from '../inventory/entities/inventory-movement.entity';
import { ProductVariantConfig } from '../products/entities/product-variant-config.entity';
import { User } from '../users/entities/user.entity';

describe('OrdersService - Actualización de estado de pedidos', () => {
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

  describe('1. Caso Exitoso por Rol y Flujo Canónico', () => {
    it('ADMIN: debe actualizar orden HOME_DELIVERY de PENDING a ON_ROUTE y registrar auditoría', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-1',
        orderNumber: 'A1B2C3D4',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        customerId: 'cust-1',
        delivery: { branchId: null },
      };

      const adminActor = {
        id: 'admin-uuid-1',
        roles: ['ADMIN'],
      };

      const savedHistory: any[] = [];
      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
        create: jest.fn().mockImplementation((entityClass, data) => data),
        save: jest.fn().mockImplementation(async (entityClass, data) => {
          if (entityClass === OrderStatusHistory) {
            savedHistory.push(data);
          }
          return data;
        }),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const result = await service.updateStatus(
        'ord-uuid-1',
        { status: OrderStatus.ON_ROUTE, notes: 'Despacho iniciado' },
        adminActor,
      );

      expect(result.status).toBe(OrderStatus.ON_ROUTE);
      expect(fakeTx.save).toHaveBeenCalledTimes(2);
      expect(savedHistory[0]).toMatchObject({
        statusBefore: OrderStatus.PENDING,
        statusAfter: OrderStatus.ON_ROUTE,
        changedById: 'admin-uuid-1',
        notes: 'Despacho iniciado',
      });
      expect(
        mockEventsPublisher.publishOrderStatusChanged,
      ).toHaveBeenCalledTimes(1);
    });

    it('CAJERO: debe actualizar orden PICKUP de READY_FOR_PICKUP a DELIVERED en su sucursal', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-2',
        orderNumber: 'PICK1234',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'cust-2',
        delivery: { branchId: 'branch-central-uuid' },
      };

      const cashierActor = {
        id: 'cashier-uuid-1',
        roles: ['CAJERO'],
        branchId: 'branch-central-uuid',
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
        create: jest.fn().mockImplementation((entityClass, data) => data),
        save: jest.fn().mockResolvedValue({}),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const result = await service.updateStatus(
        'ord-uuid-2',
        { status: OrderStatus.DELIVERED },
        cashierActor,
      );

      expect(result.status).toBe(OrderStatus.DELIVERED);
      expect(fakeTx.save).toHaveBeenCalledTimes(2);
      expect(mockEventsPublisher.publishOrderStatusChanged).toHaveBeenCalled();
    });

    it('BODEGA: debe actualizar orden PICKUP de PENDING a READY_FOR_PICKUP en su sucursal', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-3',
        orderNumber: 'PACK1234',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'cust-3',
        delivery: { branchId: 'branch-bodega-1' },
      };

      const warehouseActor = {
        id: 'warehouse-uuid-1',
        roles: ['BODEGA'],
        branchId: 'branch-bodega-1',
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
        create: jest.fn().mockImplementation((entityClass, data) => data),
        save: jest.fn().mockResolvedValue({}),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const result = await service.updateStatus(
        'ord-uuid-3',
        { status: OrderStatus.READY_FOR_PICKUP },
        warehouseActor,
      );

      expect(result.status).toBe(OrderStatus.READY_FOR_PICKUP);
    });

    it('CLIENTE: debe poder cancelar su propia orden en estado PENDING', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-4',
        orderNumber: 'CUST1234',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        customerId: 'client-uuid-99',
      };

      const clientActor = {
        id: 'client-uuid-99',
        type: 'CUSTOMER',
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
        create: jest.fn().mockImplementation((entityClass, data) => data),
        save: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      };

      jest
        .spyOn(service as any, 'releaseOrderReservations')
        .mockResolvedValue({ releasedCount: 2 });

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const result = await service.updateStatus(
        'ord-uuid-4',
        {
          status: OrderStatus.CANCELLED,
          notes: 'Cliente solicitó cancelación',
        },
        clientActor,
      );

      expect(result.status).toBe(OrderStatus.CANCELLED);
      expect((service as any).releaseOrderReservations).toHaveBeenCalledWith(
        'ord-uuid-4',
        fakeTx,
      );
      expect(fakeTx.update).toHaveBeenCalledWith(
        Payment,
        { orderId: 'ord-uuid-4', status: PaymentStatus.PENDING },
        { status: PaymentStatus.CANCELLED },
      );
    });
  });

  describe('2. Entradas Inválidas y Reglas de la Máquina de Estados', () => {
    it('debe rechazar READY_FOR_PICKUP si el método es HOME_DELIVERY', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-5',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      await expect(
        service.updateStatus(
          'ord-uuid-5',
          { status: OrderStatus.READY_FOR_PICKUP },
          { id: 'admin-1', roles: ['ADMIN'] },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar cualquier transición desde un estado terminal (DELIVERED)', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-6',
        status: OrderStatus.DELIVERED,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      await expect(
        service.updateStatus(
          'ord-uuid-6',
          { status: OrderStatus.PENDING },
          { id: 'admin-1', roles: ['ADMIN'] },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar cualquier transición desde un estado terminal (CANCELLED)', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-7',
        status: OrderStatus.CANCELLED,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      await expect(
        service.updateStatus(
          'ord-uuid-7',
          { status: OrderStatus.PENDING },
          { id: 'admin-1', roles: ['ADMIN'] },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('CLIENTE: debe rechazar si intenta avanzar el estado a DELIVERED', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-8',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        customerId: 'client-1',
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      await expect(
        service.updateStatus(
          'ord-uuid-8',
          { status: OrderStatus.DELIVERED },
          { id: 'client-1', type: 'CUSTOMER' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('CLIENTE: debe rechazar cancelar una orden que ya está en ON_ROUTE', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-9',
        status: OrderStatus.ON_ROUTE,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        customerId: 'client-1',
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      await expect(
        service.updateStatus(
          'ord-uuid-9',
          { status: OrderStatus.CANCELLED },
          { id: 'client-1', type: 'CUSTOMER' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('CAJERO: debe rechazar si intenta marcar ON_ROUTE (exclusivo de bodega/despacho)', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-10',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        delivery: { branchId: 'branch-1' },
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      await expect(
        service.updateStatus(
          'ord-uuid-10',
          { status: OrderStatus.ON_ROUTE },
          { id: 'cashier-1', roles: ['CAJERO'], branchId: 'branch-1' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('BODEGA: debe rechazar si intenta marcar DELIVERED una orden de retiro en tienda', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-11',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        delivery: { branchId: 'branch-1' },
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      await expect(
        service.updateStatus(
          'ord-uuid-11',
          { status: OrderStatus.DELIVERED },
          { id: 'warehouse-1', roles: ['BODEGA'], branchId: 'branch-1' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('3. Ausencia de Recursos', () => {
    it('debe lanzar NotFoundException si la orden por ID no existe', async () => {
      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(null),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      await expect(
        service.updateStatus(
          'inexistent-uuid',
          { status: OrderStatus.PENDING },
          { id: 'admin-1', roles: ['ADMIN'] },
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('4. Límites, Sucursales y Prevención de IDOR', () => {
    it('FORBIDDEN_BRANCH_MISMATCH: debe rechazar si cajero de Sucursal A intenta actualizar orden de Sucursal B', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-12',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        delivery: { branchId: 'sucursal-b-uuid' },
      };

      const cashierSucursalA = {
        id: 'cashier-a',
        roles: ['CAJERO'],
        branchId: 'sucursal-a-uuid',
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      try {
        await service.updateStatus(
          'ord-uuid-12',
          { status: OrderStatus.DELIVERED },
          cashierSucursalA,
        );
        fail('Debería haber lanzado ForbiddenException');
      } catch (error: any) {
        expect(error).toBeInstanceOf(ForbiddenException);
        const resp = error.getResponse();
        expect(resp.error.code).toBe('FORBIDDEN_BRANCH_MISMATCH');
      }
    });

    it('ADMIN con sucursal global debe poder gestionar órdenes de cualquier sucursal', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-13',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        delivery: { branchId: 'sucursal-b-uuid' },
      };

      const globalAdmin = {
        id: 'admin-global',
        roles: ['ADMIN'],
        branchId: null,
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
        create: jest.fn().mockImplementation((cls, data) => data),
        save: jest.fn().mockResolvedValue({}),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const result = await service.updateStatus(
        'ord-uuid-13',
        { status: OrderStatus.DELIVERED },
        globalAdmin,
      );

      expect(result.status).toBe(OrderStatus.DELIVERED);
    });

    it('FORBIDDEN_CUSTOMER_MISMATCH: debe rechazar si un cliente intenta cancelar la orden de otro cliente', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-14',
        status: OrderStatus.NEW,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        customerId: 'legitimate-owner-uuid',
      };

      const impostorClient = {
        id: 'impostor-uuid',
        type: 'CUSTOMER',
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      try {
        await service.updateStatus(
          'ord-uuid-14',
          { status: OrderStatus.CANCELLED },
          impostorClient,
        );
        fail('Debería haber lanzado ForbiddenException');
      } catch (error: any) {
        expect(error).toBeInstanceOf(ForbiddenException);
        const resp = error.getResponse();
        expect(resp.error.code).toBe('FORBIDDEN_CUSTOMER_MISMATCH');
      }
    });

    it('Idempotencia / No-Op: Si oldStatus === newStatus, retorna sin cambios ni eventos duplicados', async () => {
      const existingOrder: any = {
        id: 'ord-uuid-15',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
      };

      const fakeTx: any = {
        findOne: jest.fn().mockResolvedValue(existingOrder),
        save: jest.fn(),
      };

      mockOrderRepository.manager.transaction.mockImplementation(
        async (cb: any) => cb(fakeTx),
      );

      const result = await service.updateStatus(
        'ord-uuid-15',
        { status: OrderStatus.PENDING },
        { id: 'admin-1', roles: ['ADMIN'] },
      );

      expect(result.status).toBe(OrderStatus.PENDING);
      expect(fakeTx.save).not.toHaveBeenCalled();
      expect(
        mockEventsPublisher.publishOrderStatusChanged,
      ).not.toHaveBeenCalled();
    });
  });
});
