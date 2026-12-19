import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { OrderStateTransitionService } from './order-state-transition.service';
import { OrderStateMachineService } from './order-state-machine.service';
import { OrderCancellationCoordinatorService } from './order-cancellation-coordinator.service';
import { OrderInventoryCoordinatorService } from './order-inventory-coordinator.service';
import { OrderOutboxService } from './order-outbox.service';
import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';

describe('OrderStateTransitionService', () => {
  let service: OrderStateTransitionService;

  const mockStateMachine = new OrderStateMachineService();
  const mockCancellationCoordinator = {
    cancelOrder: jest.fn().mockResolvedValue(undefined),
  };
  const mockInventoryCoordinator = {
    consumeOrderReservations: jest.fn().mockResolvedValue({ consumedCount: 1 }),
    releaseOrderReservations: jest.fn().mockResolvedValue({ releasedCount: 1 }),
  };
  const mockOutboxService = {
    enqueue: jest.fn().mockResolvedValue({ id: 'outbox-uuid-1' }),
    publishEvent: jest.fn().mockResolvedValue({ id: 'outbox-uuid-1' }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrderStateTransitionService,
        {
          provide: OrderStateMachineService,
          useValue: mockStateMachine,
        },
        {
          provide: OrderCancellationCoordinatorService,
          useValue: mockCancellationCoordinator,
        },
        {
          provide: OrderInventoryCoordinatorService,
          useValue: mockInventoryCoordinator,
        },
        {
          provide: OrderOutboxService,
          useValue: mockOutboxService,
        },
      ],
    }).compile();

    service = module.get<OrderStateTransitionService>(
      OrderStateTransitionService,
    );
  });

  describe('resolveActorRole', () => {
    it('debe resolver ADMIN cuando el actor es string o nulo', () => {
      expect(service.resolveActorRole(null)).toBe('ADMIN');
      expect(service.resolveActorRole('admin-id')).toBe('ADMIN');
    });

    it('debe resolver CLIENTE cuando el actor posee tipo CUSTOMER o rol CLIENTE', () => {
      expect(service.resolveActorRole({ type: 'CUSTOMER' })).toBe('CLIENTE');
      expect(service.resolveActorRole({ roles: [{ name: 'CLIENTE' }] })).toBe(
        'CLIENTE',
      );
    });

    it('debe resolver ADMIN si posee rol administrativo o permiso orders:update', () => {
      expect(
        service.resolveActorRole({ roles: [{ name: 'SUPERADMIN' }] }),
      ).toBe('ADMIN');
      expect(service.resolveActorRole({ permissions: ['orders:update'] })).toBe(
        'ADMIN',
      );
    });

    it('debe resolver CAJERO si posee rol de caja o ventas', () => {
      expect(service.resolveActorRole({ roles: [{ name: 'CAJERO' }] })).toBe(
        'CAJERO',
      );
    });

    it('debe resolver BODEGA si posee rol de almacen o bodega', () => {
      expect(service.resolveActorRole({ roles: [{ name: 'BODEGA' }] })).toBe(
        'BODEGA',
      );
    });

    it('debe resolver OTHER para cualquier rol no mapeado', () => {
      expect(service.resolveActorRole({ roles: [{ name: 'AUDITOR' }] })).toBe(
        'OTHER',
      );
    });
  });

  describe('validateRoleStatusTransition', () => {
    it('debe permitir cualquier transicion al rol ADMIN', () => {
      expect(() =>
        service.validateRoleStatusTransition(
          'ADMIN',
          OrderStatus.PENDING,
          OrderStatus.CANCELLED,
        ),
      ).not.toThrow();
    });

    it('debe restringir al rol CLIENTE exclusivamente a la cancelacion', () => {
      expect(() =>
        service.validateRoleStatusTransition(
          'CLIENTE',
          OrderStatus.PENDING,
          OrderStatus.CANCELLED,
        ),
      ).not.toThrow();

      expect(() =>
        service.validateRoleStatusTransition(
          'CLIENTE',
          OrderStatus.PENDING,
          OrderStatus.READY_FOR_PICKUP,
        ),
      ).toThrow(ForbiddenException);
    });

    it('debe permitir al rol BODEGA transicionar a PENDING, READY_FOR_PICKUP y ON_ROUTE', () => {
      expect(() =>
        service.validateRoleStatusTransition(
          'BODEGA',
          OrderStatus.NEW,
          OrderStatus.PENDING,
        ),
      ).not.toThrow();

      expect(() =>
        service.validateRoleStatusTransition(
          'BODEGA',
          OrderStatus.READY_FOR_PICKUP,
          OrderStatus.DELIVERED,
        ),
      ).toThrow(ForbiddenException);
    });

    it('debe permitir al rol CAJERO transicionar a DELIVERED pero no a ON_ROUTE', () => {
      expect(() =>
        service.validateRoleStatusTransition(
          'CAJERO',
          OrderStatus.READY_FOR_PICKUP,
          OrderStatus.DELIVERED,
        ),
      ).not.toThrow();

      expect(() =>
        service.validateRoleStatusTransition(
          'CAJERO',
          OrderStatus.PENDING,
          OrderStatus.ON_ROUTE,
        ),
      ).toThrow(ForbiddenException);
    });
  });

  describe('validateBranchScope', () => {
    it('debe omitir validacion de sucursal para administradores', () => {
      expect(() =>
        service.validateBranchScope('ADMIN', 'branch-1', 'branch-2'),
      ).not.toThrow();
    });

    it('debe rechazar transicion si la sucursal del empleado no coincide con la del pedido', () => {
      expect(() =>
        service.validateBranchScope('CAJERO', 'branch-1', 'branch-2'),
      ).toThrow(ForbiddenException);
    });

    it('debe permitir transicion si la sucursal del empleado coincide con la del pedido', () => {
      expect(() =>
        service.validateBranchScope('CAJERO', 'branch-1', 'branch-1'),
      ).not.toThrow();
    });
  });

  describe('validateCustomerOwnership', () => {
    it('debe permitir transicion si el actor es el cliente dueno del pedido', () => {
      expect(() =>
        service.validateCustomerOwnership(
          'CLIENTE',
          'cust-uuid-1',
          'cust-uuid-1',
        ),
      ).not.toThrow();
    });

    it('debe lanzar ForbiddenException si un cliente intenta modificar pedido ajeno', () => {
      expect(() =>
        service.validateCustomerOwnership(
          'CLIENTE',
          'cust-uuid-attacker',
          'cust-uuid-victim',
        ),
      ).toThrow(ForbiddenException);
    });
  });

  describe('processOrderStateTransition', () => {
    it('debe retornar isNoOp true si el nuevo estado es identico al estado actual', async () => {
      const order = {
        id: 'ord-1',
        status: OrderStatus.PENDING,
      } as any;

      const mockTx: any = {};

      const result = await service.processOrderStateTransition(
        order,
        { status: OrderStatus.PENDING },
        { roles: [{ name: 'ADMIN' }] },
        mockTx,
      );

      expect(result.isNoOp).toBe(true);
      expect(result.order.status).toBe(OrderStatus.PENDING);
    });

    it('debe rechazar entrega presencial si el pago no esta aprobado en modalidad con pasarela', async () => {
      const order = {
        id: 'ord-1',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        paymentMethod: PaymentMethod.CREDIT_CARD,
        delivery: { branchId: 'branch-1' },
      } as any;

      const mockTx: any = {
        findOne: jest.fn().mockResolvedValue({
          id: 'pay-1',
          orderId: 'ord-1',
          status: PaymentStatus.PENDING,
        }),
      };

      await expect(
        service.processOrderStateTransition(
          order,
          { status: OrderStatus.DELIVERED },
          { branchId: 'branch-1', roles: [{ name: 'CAJERO' }] },
          mockTx,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe coordinar consumo de inventario y actualizar estado al entregar presencialmente', async () => {
      const order = {
        id: 'ord-1',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        paymentMethod: PaymentMethod.CREDIT_CARD,
        delivery: { branchId: 'branch-1' },
      } as any;

      const mockTx: any = {
        findOne: jest.fn().mockResolvedValue({
          id: 'pay-1',
          status: PaymentStatus.APPROVED,
        }),
        save: jest.fn().mockImplementation((entityClass, obj) => obj),
        create: jest.fn().mockImplementation((entityClass, obj) => obj),
      };

      const result = await service.processOrderStateTransition(
        order,
        { status: OrderStatus.DELIVERED },
        { branchId: 'branch-1', roles: [{ name: 'CAJERO' }] },
        mockTx,
      );

      expect(result.isNoOp).toBe(false);
      expect(order.status).toBe(OrderStatus.DELIVERED);
      expect(
        mockInventoryCoordinator.consumeOrderReservations,
      ).toHaveBeenCalledWith(order.id, mockTx, expect.any(String));
      expect(mockOutboxService.enqueue).toHaveBeenCalled();
    });

    it('BE-WOMPI-20: bloquea que un administrador pase a preparación/despacho/entrega una orden WOMPI con pago PENDING (incluso con confirmPayment=true)', async () => {
      const wompiPendingOrder = {
        id: 'ord-wmp-pending',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.PICKUP,
        paymentMethod: PaymentMethod.WOMPI,
        delivery: { branchId: 'branch-1' },
      } as any;

      const mockTx: any = {
        findOne: jest.fn().mockResolvedValue({
          id: 'pay-wmp-pending',
          orderId: 'ord-wmp-pending',
          paymentMethod: PaymentMethod.WOMPI,
          status: PaymentStatus.PENDING,
        }),
        save: jest.fn(),
        create: jest.fn(),
      };

      await expect(
        service.processOrderStateTransition(
          wompiPendingOrder,
          { status: OrderStatus.READY_FOR_PICKUP },
          { roles: [{ name: 'ADMIN' }] },
          mockTx,
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.processOrderStateTransition(
          wompiPendingOrder,
          { status: OrderStatus.DELIVERED, confirmPayment: true },
          { roles: [{ name: 'ADMIN' }] },
          mockTx,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(mockTx.save).not.toHaveBeenCalled();
    });
  });
});
