import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { canCancelOrder } from './helpers/can-cancel-order.helper';
import { OrderStatus } from './enums/order-status.enum';
import { DeliveryMethod } from './enums/delivery-method.enum';
import { Order } from './entities/order.entity';
import { CheckoutIdempotency } from './entities/checkout-idempotency.entity';
import { CheckoutIdempotencyStatus } from './enums/checkout-idempotency-status.enum';
import { CheckoutSource } from './enums/checkout-source.enum';
import { DeliveryType } from './enums/delivery-type.enum';
import { PaymentMethod } from '../payments/enums/payment-method.enum';
import { PaymentStatus } from '../payments/enums/payment-status.enum';
import { Payment } from '../payments/entities/payment.entity';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import { InventoryReservation } from '../inventory/entities/inventory-reservation.entity';
import { ReservationStatus } from '../inventory/enums/reservation-status.enum';
import { OrdersService } from './orders.service';
import { CustomerOrdersService } from './services/customer-orders.service';
import { OrderCancellationCoordinatorService } from './services/order-cancellation-coordinator.service';
import { OrderStateTransitionService } from './services/order-state-transition.service';
import { Customer } from '../customers/entities/customer.entity';
import { GuestCustomer } from './entities/guest-customer.entity';
import { Branch } from '../branches/entities/branch.entity';
import { Product } from '../products/entities/product.entity';
import { ProductVariantConfig } from '../products/entities/product-variant-config.entity';

jest.mock('../inventory/helpers/sync-inventory-stock.helper', () => ({
  syncInventoryStockAndProduct: jest.fn().mockResolvedValue(undefined),
}));

describe('FE-07 — Cancelación de pedidos, propiedad en idempotencia y flujo financiero', () => {
  const ownerCustomer = { id: 'cust-owner-1', type: 'CUSTOMER' as const };
  const otherCustomer = { id: 'cust-intruder-2', type: 'CUSTOMER' as const };
  const adminActor = { id: 'admin-1', roles: ['ADMIN'] };
  const staffCashier = {
    id: 'staff-cashier-1',
    roles: ['CAJERO'],
    branchId: 'branch-1',
  };
  const staffWarehouse = {
    id: 'staff-warehouse-1',
    roles: ['BODEGA'],
    branchId: 'branch-1',
  };

  describe('1. Matriz pura canCancelOrder(order, actor)', () => {
    it.each([
      [OrderStatus.NEW, ownerCustomer, true],
      [OrderStatus.PENDING, ownerCustomer, true],
      [OrderStatus.READY_FOR_PICKUP, ownerCustomer, false],
      [OrderStatus.ON_ROUTE, ownerCustomer, false],
      [OrderStatus.DELIVERED, ownerCustomer, false],
      [OrderStatus.CANCELLED, ownerCustomer, false],
      [OrderStatus.NEW, otherCustomer, false],
      [OrderStatus.PENDING, otherCustomer, false],
      [OrderStatus.NEW, staffCashier, true],
      [OrderStatus.PENDING, staffCashier, true],
      [OrderStatus.READY_FOR_PICKUP, staffCashier, true],
      [OrderStatus.ON_ROUTE, staffCashier, false],
      [OrderStatus.DELIVERED, staffCashier, false],
      [OrderStatus.CANCELLED, staffCashier, false],
      [OrderStatus.READY_FOR_PICKUP, staffWarehouse, false],
      [OrderStatus.PENDING, staffWarehouse, true],
      [OrderStatus.NEW, adminActor, true],
      [OrderStatus.PENDING, adminActor, true],
      [OrderStatus.READY_FOR_PICKUP, adminActor, true],
      [OrderStatus.ON_ROUTE, adminActor, true],
      [OrderStatus.DELIVERED, adminActor, false],
      [OrderStatus.CANCELLED, adminActor, false],
      [OrderStatus.NEW, null, false],
    ])(
      'estado %s con actor evaluado -> canCancel = %s',
      (status, actor, expected) => {
        const order = {
          status,
          customerId: ownerCustomer.id,
          delivery: { branchId: 'branch-1' },
        };
        expect(canCancelOrder(order, actor)).toBe(expected);
      },
    );
  });

  describe('2. Propiedad estricta en operaciones idempotentes (cero replay cruzado)', () => {
    let ordersService: OrdersService;
    let idempotencyRepo: any;
    let orderRepo: any;

    beforeEach(async () => {
      idempotencyRepo = {
        findOne: jest.fn(),
        createQueryBuilder: jest.fn().mockReturnValue({
          delete: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({ affected: 0 }),
        }),
      };
      orderRepo = {
        manager: { transaction: jest.fn() },
        findOne: jest.fn(),
      };

      const mod: TestingModule = await Test.createTestingModule({
        providers: [
          OrdersService,
          { provide: getRepositoryToken(Order), useValue: orderRepo },
          {
            provide: getRepositoryToken(Customer),
            useValue: {
              findOne: jest.fn(async ({ where }: any) => ({
                id: where.id,
                isActive: true,
              })),
            },
          },
          { provide: getRepositoryToken(GuestCustomer), useValue: {} },
          {
            provide: getRepositoryToken(Branch),
            useValue: {
              findOne: jest.fn().mockResolvedValue({
                id: 'branch-1',
                isActive: true,
                allowsPickup: true,
              }),
            },
          },
          { provide: getRepositoryToken(Product), useValue: {} },
          { provide: getRepositoryToken(ProductVariantConfig), useValue: {} },
          {
            provide: getRepositoryToken(CheckoutIdempotency),
            useValue: idempotencyRepo,
          },
        ],
      }).compile();

      ordersService = mod.get<OrdersService>(OrdersService);
    });

    it('impide que otro cliente reciba replay idempotente de checkout, transición No-Op o orden ya cancelada (403)', async () => {
      const idempotencyKey = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
      idempotencyRepo.findOne.mockResolvedValueOnce({
        key: idempotencyKey,
        customerId: ownerCustomer.id,
        requestHash: 'any-hash',
        status: CheckoutIdempotencyStatus.COMPLETED,
        response: { success: true, data: { id: 'ord-secret-1' } },
      });

      await expect(
        ordersService.checkout(
          {
            source: CheckoutSource.BUY_NOW,
            items: [{ productId: 'p-1', variantId: 'v-1', quantity: 1 }],
            contact: {
              name: 'Intruso',
              email: 'intruso@iris.sv',
              phone: '+50371234567',
            },
            delivery: {
              deliveryType: DeliveryType.STORE_PICKUP,
              branchId: 'branch-1',
            },
            paymentMethod: PaymentMethod.PAY_AT_STORE,
          } as any,
          otherCustomer.id,
          idempotencyKey,
        ),
      ).rejects.toThrow(ForbiddenException);

      const transitionService = new OrderStateTransitionService();
      const alreadyCancelledOwnerOrder = {
        id: 'ord-cancelled-1',
        orderNumber: 'ORDA0001',
        status: OrderStatus.CANCELLED,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        customerId: ownerCustomer.id,
      } as Order;

      await expect(
        transitionService.processOrderStateTransition(
          alreadyCancelledOwnerOrder,
          { status: OrderStatus.CANCELLED },
          otherCustomer,
          {} as any,
        ),
      ).rejects.toThrow(ForbiddenException);

      const coordinator = new OrderCancellationCoordinatorService();
      await expect(
        coordinator.cancelOrder(
          alreadyCancelledOwnerOrder,
          {} as any,
          otherCustomer,
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('3. Exposición de canCancel, rechazo 409/404 y flujo financiero sin reembolso falso', () => {
    let customerOrdersService: CustomerOrdersService;
    let orderRepo: any;
    let txMock: any;

    beforeEach(async () => {
      txMock = {
        findOne: jest.fn(),
        find: jest.fn().mockResolvedValue([]),
        save: jest.fn(async (_cls: any, entity: any) => entity),
        create: jest.fn((_cls: any, data: any) => data),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
      };

      orderRepo = {
        createQueryBuilder: jest.fn(),
        findOne: jest.fn(),
        manager: {
          transaction: jest.fn(async (cb: any) => cb(txMock)),
        },
      };

      const mod: TestingModule = await Test.createTestingModule({
        providers: [
          CustomerOrdersService,
          OrderCancellationCoordinatorService,
          { provide: getRepositoryToken(Order), useValue: orderRepo },
          {
            provide: getRepositoryToken(Customer),
            useValue: { exists: jest.fn().mockResolvedValue(true) },
          },
        ],
      }).compile();

      customerOrdersService = mod.get<CustomerOrdersService>(
        CustomerOrdersService,
      );
    });

    it('expone canCancel en detalle de pedido y rechaza con 404 pedido ajeno y con 409 pedido no cancelable', async () => {
      orderRepo.findOne
        .mockResolvedValueOnce({
          id: 'ord-1',
          orderNumber: 'ORDNEW01',
          status: OrderStatus.PENDING,
          customerId: ownerCustomer.id,
          deliveryMethod: DeliveryMethod.HOME_DELIVERY,
          totalAmount: '30.00',
          items: [],
          statusHistory: [],
        })
        .mockResolvedValueOnce({
          id: 'ord-2',
          orderNumber: 'ORDROUT1',
          status: OrderStatus.ON_ROUTE,
          customerId: ownerCustomer.id,
          deliveryMethod: DeliveryMethod.HOME_DELIVERY,
          totalAmount: '30.00',
          items: [],
          statusHistory: [],
        });

      const pendingDetail = await customerOrdersService.findOneByOrderNumber(
        ownerCustomer.id,
        'ORDNEW01',
      );
      expect(pendingDetail.canCancel).toBe(true);

      const onRouteDetail = await customerOrdersService.findOneByOrderNumber(
        ownerCustomer.id,
        'ORDROUT1',
      );
      expect(onRouteDetail.canCancel).toBe(false);

      txMock.findOne.mockResolvedValueOnce(null);
      await expect(
        customerOrdersService.cancelCustomerOrder(otherCustomer.id, 'ORDNEW01'),
      ).rejects.toThrow(NotFoundException);

      const nonCancellableOrder = {
        id: 'ord-2',
        orderNumber: 'ORDROUT1',
        status: OrderStatus.ON_ROUTE,
        customerId: ownerCustomer.id,
      };
      txMock.findOne
        .mockResolvedValueOnce(nonCancellableOrder)
        .mockResolvedValueOnce(nonCancellableOrder);

      await expect(
        customerOrdersService.cancelCustomerOrder(ownerCustomer.id, 'ORDROUT1'),
      ).rejects.toThrow(ConflictException);
    });

    it('cancela pedido NO pagado (PAY_AT_STORE) liberando reservas y pedido PAGADO (CARD) restaurando stock y dejando REFUND_PENDING sin reembolso simulado', async () => {
      const unpaidOrder: any = {
        id: 'ord-unpaid-1',
        orderNumber: 'UNPAID01',
        status: OrderStatus.NEW,
        customerId: ownerCustomer.id,
        deliveryMethod: DeliveryMethod.PICKUP,
        items: [],
      };
      const pendingPayment: any = {
        id: 'pay-unpaid-1',
        orderId: 'ord-unpaid-1',
        paymentMethod: PaymentMethod.PAY_AT_STORE,
        status: PaymentStatus.PENDING,
      };
      const activeReservation: any = {
        id: 'res-1',
        orderId: 'ord-unpaid-1',
        inventoryId: 'inv-1',
        productId: 'prod-1',
        quantity: 2,
        status: ReservationStatus.ACTIVE,
      };

      txMock.findOne
        .mockResolvedValueOnce(unpaidOrder)
        .mockResolvedValueOnce(unpaidOrder)
        .mockResolvedValueOnce(pendingPayment)
        .mockResolvedValueOnce({ id: 'inv-1', stock: 10, reserved: 2 });
      txMock.find.mockResolvedValueOnce([activeReservation]);

      const unpaidOutcome = await customerOrdersService.cancelCustomerOrder(
        ownerCustomer.id,
        'UNPAID01',
        'Ya no pasaré por sucursal',
      );

      expect(unpaidOutcome.status).toBe(OrderStatus.CANCELLED);
      expect(unpaidOutcome.canCancel).toBe(false);
      expect(pendingPayment.status).toBe(PaymentStatus.CANCELLED);
      expect(activeReservation.status).toBe(ReservationStatus.RELEASED);

      const paidOrder: any = {
        id: 'ord-paid-1',
        orderNumber: 'PAID0001',
        status: OrderStatus.PENDING,
        customerId: ownerCustomer.id,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        items: [{ id: 'item-1', sku: 'SKU-RING-1', quantity: 3 }],
      };
      const approvedPayment: any = {
        id: 'pay-paid-1',
        orderId: 'ord-paid-1',
        paymentMethod: PaymentMethod.CARD,
        status: PaymentStatus.APPROVED,
        amount: '75.00',
      };
      const variantDetail: Partial<InventoryDetail> = {
        id: 'det-ring-1',
        inventoryId: 'inv-ring-1',
        sku: 'SKU-RING-1',
        stock: 4,
      };

      txMock.findOne
        .mockResolvedValueOnce(paidOrder)
        .mockResolvedValueOnce(paidOrder)
        .mockResolvedValueOnce(approvedPayment)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(variantDetail);

      const paidOutcome = await customerOrdersService.cancelCustomerOrder(
        ownerCustomer.id,
        'PAID0001',
        'Error al elegir talla',
      );

      expect(paidOutcome.status).toBe(OrderStatus.CANCELLED);
      expect(paidOutcome.financialStatus).toBe('REFUND_PENDING');
      expect(approvedPayment.status).toBe(PaymentStatus.REFUND_PENDING);
      expect(approvedPayment.refundReference).toBeNull();
      expect(approvedPayment.refundedAt).toBeNull();
      expect(approvedPayment.refundPendingAt).toBeInstanceOf(Date);
      expect(variantDetail.stock).toBe(7);
      expect(txMock.create).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          statusAfter: OrderStatus.CANCELLED,
          changedById: null,
          notes: expect.stringContaining(
            `[actor=CUSTOMER:${ownerCustomer.id}]`,
          ),
        }),
      );
    });
  });
});
