import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { OrdersService } from '../orders.service';
import { Order } from '../entities/order.entity';
import { OrderItem } from '../entities/order-item.entity';
import { OrderDelivery } from '../entities/order-delivery.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryType } from '../enums/delivery-type.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { OrderStatusHistory } from '../entities/order-status-history.entity';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { EcommercePaymentMethodPolicy } from '../../payments/wompi/policies/ecommerce-payment-method.policy';
import { Branch } from '../../branches/entities/branch.entity';
import { Product } from '../../products/entities/product.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { GuestCustomer } from '../entities/guest-customer.entity';
import { CheckoutIdempotency } from '../entities/checkout-idempotency.entity';
import { CheckoutIdempotencyStatus } from '../enums/checkout-idempotency-status.enum';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { InventoryDetail } from '../../inventory/entities/inventory-detail.entity';
import { InventoryReservation } from '../../inventory/entities/inventory-reservation.entity';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { ReservationStatus } from '../../inventory/enums/reservation-status.enum';
import { MovementType } from '../../inventory/enums/movement-type.enum';
import { MovementChannel } from '../../inventory/enums/movement-channel.enum';
import { OrderPricingService } from './order-pricing.service';
import { OrderInventoryCoordinatorService } from './order-inventory-coordinator.service';
import { OrderStateTransitionService } from './order-state-transition.service';
import { OrderStateMachineService } from './order-state-machine.service';
import { OrderCancellationCoordinatorService } from './order-cancellation-coordinator.service';
import { OrderOutboxService } from './order-outbox.service';
import { OrderEventsPublisherService } from './order-events-publisher.service';
import {
  MOCK_BRANCH_CENTRAL,
  MOCK_BRANCH_SANTA_ANA,
  MOCK_CUSTOMER_USER,
  MOCK_CASHIER_USER,
  MOCK_ADMIN_USER,
  createMockProductWithInventory,
  CARD_HOME_DELIVERY_CHECKOUT_FIXTURE,
  PAY_AT_STORE_PICKUP_CHECKOUT_FIXTURE,
  CARD_PICKUP_CHECKOUT_FIXTURE,
} from '../fixtures/order-multimodal.fixtures';

describe('OrdersService', () => {
  let ordersService: OrdersService;
  let pricingService: OrderPricingService;
  let inventoryCoordinator: OrderInventoryCoordinatorService;
  let stateTransitionService: OrderStateTransitionService;
  let cancellationCoordinator: OrderCancellationCoordinatorService;

  let mockOrderRepo: any;
  let mockCustomerRepo: any;
  let mockGuestCustomerRepo: any;
  let mockBranchRepo: any;
  let mockProductRepo: any;
  let mockVariantConfigRepo: any;
  let mockIdempotencyRepo: any;
  let mockReservationRepo: any;
  let mockInventoryRepo: any;
  let mockInventoryDetailRepo: any;
  let mockMovementRepo: any;
  let mockOutboxService: any;
  let mockEventsPublisher: any;

  beforeEach(async () => {
    mockOrderRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
      create: jest.fn().mockImplementation((entity) => entity),
      manager: {
        transaction: jest.fn().mockImplementation(async (cb) => {
          return cb(mockOrderRepo.manager);
        }),
        findOne: jest.fn(),
        find: jest.fn().mockResolvedValue([]),
        save: jest
          .fn()
          .mockImplementation((cls, entity) => Promise.resolve(entity ?? cls)),
        create: jest.fn().mockImplementation((cls, entity) => entity ?? cls),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        getRepository: jest.fn().mockReturnValue({
          findOne: jest.fn(),
          find: jest.fn().mockResolvedValue([]),
        }),
        createQueryBuilder: jest.fn().mockImplementation((entityClass) => ({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          update: jest.fn().mockReturnThis(),
          set: jest.fn().mockReturnThis(),
          delete: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({ affected: 1 }),
          getMany: jest.fn().mockResolvedValue([]),
          getOne: jest.fn().mockResolvedValue(null),
        })),
      },
    };

    mockCustomerRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: MOCK_CUSTOMER_USER.id,
        isActive: true,
      }),
      manager: mockOrderRepo.manager,
    };
    mockGuestCustomerRepo = { findOne: jest.fn() };
    mockBranchRepo = {
      findOne: jest.fn().mockResolvedValue(MOCK_BRANCH_CENTRAL),
    };
    mockProductRepo = { findOne: jest.fn() };
    mockVariantConfigRepo = { findOne: jest.fn() };
    mockIdempotencyRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
      create: jest.fn().mockImplementation((entity) => entity),
      createQueryBuilder: jest.fn().mockReturnValue({
        delete: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 0 }),
      }),
    };
    mockReservationRepo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
      manager: mockOrderRepo.manager,
    };
    mockInventoryRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };
    mockInventoryDetailRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };
    mockMovementRepo = {
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };
    mockOutboxService = {
      enqueue: jest.fn().mockResolvedValue({ id: 'outbox-uuid-1' }),
      processPendingEvents: jest.fn().mockResolvedValue(undefined),
    };
    mockEventsPublisher = {
      publishOrderStatusChanged: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        OrderPricingService,
        OrderInventoryCoordinatorService,
        OrderStateTransitionService,
        OrderStateMachineService,
        OrderCancellationCoordinatorService,
        { provide: getRepositoryToken(Order), useValue: mockOrderRepo },
        { provide: getRepositoryToken(Customer), useValue: mockCustomerRepo },
        {
          provide: getRepositoryToken(GuestCustomer),
          useValue: mockGuestCustomerRepo,
        },
        { provide: getRepositoryToken(Branch), useValue: mockBranchRepo },
        { provide: getRepositoryToken(Product), useValue: mockProductRepo },
        {
          provide: getRepositoryToken(ProductVariantConfig),
          useValue: mockVariantConfigRepo,
        },
        {
          provide: getRepositoryToken(CheckoutIdempotency),
          useValue: mockIdempotencyRepo,
        },
        {
          provide: getRepositoryToken(InventoryReservation),
          useValue: mockReservationRepo,
        },
        { provide: getRepositoryToken(Inventory), useValue: mockInventoryRepo },
        {
          provide: getRepositoryToken(InventoryDetail),
          useValue: mockInventoryDetailRepo,
        },
        {
          provide: getRepositoryToken(InventoryMovement),
          useValue: mockMovementRepo,
        },
        { provide: OrderOutboxService, useValue: mockOutboxService },
        {
          provide: OrderEventsPublisherService,
          useValue: mockEventsPublisher,
        },
        {
          provide: EcommercePaymentMethodPolicy,
          useValue: {
            assertAllowedForNewCheckout: jest.fn(),
            isPayAtStoreAuthorized: jest.fn().mockReturnValue(true),
            isWompiEnabled: jest.fn().mockReturnValue(true),
          },
        },
      ],
    }).compile();

    ordersService = module.get<OrdersService>(OrdersService);
    pricingService = module.get<OrderPricingService>(OrderPricingService);
    inventoryCoordinator = module.get<OrderInventoryCoordinatorService>(
      OrderInventoryCoordinatorService,
    );
    stateTransitionService = module.get<OrderStateTransitionService>(
      OrderStateTransitionService,
    );
    cancellationCoordinator = module.get<OrderCancellationCoordinatorService>(
      OrderCancellationCoordinatorService,
    );
  });

  describe('Modalidad 1: CARD y Entrega a Domicilio', () => {
    it('debe registrar salida fisica y decremento de stock unicamente en la entrega final', async () => {
      const { product, inventory, inventoryDetail } =
        createMockProductWithInventory(10, 1);

      const reservation: InventoryReservation = {
        id: 'res-card-home-1',
        orderId: 'order-card-home-1',
        productId: product.id,
        inventoryId: inventory.id,
        inventoryDetailId: inventoryDetail.id,
        quantity: 1,
        status: ReservationStatus.ACTIVE,
        branchId: null,
      } as any;

      mockOrderRepo.manager.createQueryBuilder.mockImplementation(
        (entityClass) => ({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([reservation]),
          getOne: jest
            .fn()
            .mockResolvedValue(
              entityClass === InventoryDetail ? inventoryDetail : inventory,
            ),
        }),
      );

      const result = await inventoryCoordinator.consumeOrderReservations(
        'order-card-home-1',
        mockOrderRepo.manager,
        'correlation-crd-del-1',
      );

      expect(result.consumedCount).toBe(1);
      expect(reservation.status).toBe(ReservationStatus.CONSUMED);
      expect(inventoryDetail.stock).toBe(9);
      expect(inventory.stock).toBe(9);
      expect(mockOrderRepo.manager.create).toHaveBeenCalledWith(
        InventoryMovement,
        expect.objectContaining({
          type: MovementType.OUT,
          quantity: 1,
          stockBefore: 10,
          stockAfter: 9,
        }),
      );
    });

    it('debe ser estrictamente idempotente si el consumo de reservas se ejecuta repetidamente', async () => {
      const reservation: InventoryReservation = {
        id: 'res-card-home-1',
        orderId: 'order-card-home-1',
        quantity: 1,
        status: ReservationStatus.CONSUMED,
      } as any;

      mockOrderRepo.manager.createQueryBuilder.mockReturnValue({
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([reservation]),
      });

      const result = await inventoryCoordinator.consumeOrderReservations(
        'order-card-home-1',
        mockOrderRepo.manager,
      );

      expect(result.consumedCount).toBe(0);
    });
  });

  describe('Modalidad 2: PAY_AT_STORE y Retiro en Sucursal', () => {
    it('debe mantener la reserva logica en sucursal y realizar el cobro y deduccion fisica al entregar en caja', async () => {
      const { product, inventory, inventoryDetail } =
        createMockProductWithInventory(15, 2, MOCK_BRANCH_CENTRAL.id);

      const reservation: InventoryReservation = {
        id: 'res-pas-1',
        orderId: 'order-pas-1',
        productId: product.id,
        inventoryId: inventory.id,
        inventoryDetailId: inventoryDetail.id,
        quantity: 2,
        status: ReservationStatus.ACTIVE,
        branchId: MOCK_BRANCH_CENTRAL.id,
      } as any;

      const order: Order = {
        id: 'order-pas-1',
        orderNumber: 'PAS20002',
        customerId: MOCK_CUSTOMER_USER.id,
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        paymentMethod: PaymentMethod.PAY_AT_STORE,
        delivery: {
          id: 'del-2',
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: MOCK_BRANCH_CENTRAL.id,
        } as any,
        payment: {
          id: 'pay-pas-1',
          orderId: 'order-pas-1',
          status: PaymentStatus.PENDING,
        } as any,
        items: [
          {
            id: 'item-2',
            productId: product.id,
            quantity: 2,
          } as any,
        ],
      } as any;

      mockOrderRepo.manager.createQueryBuilder.mockImplementation(
        (entityClass) => ({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([reservation]),
          getOne: jest
            .fn()
            .mockResolvedValue(
              entityClass === InventoryDetail ? inventoryDetail : inventory,
            ),
        }),
      );

      mockOrderRepo.manager.findOne
        .mockResolvedValueOnce(order.payment)
        .mockResolvedValueOnce(inventoryDetail)
        .mockResolvedValueOnce(inventory);

      const updateDto = {
        status: OrderStatus.DELIVERED,
        confirmPayment: true,
        paymentReference: 'CAJA-POS-001',
      };

      const transition =
        await stateTransitionService.processOrderStateTransition(
          order,
          updateDto,
          MOCK_CASHIER_USER,
          mockOrderRepo.manager,
        );

      expect(transition.isNoOp).toBe(false);
      expect(order.status).toBe(OrderStatus.DELIVERED);
      expect(order.payment.status).toBe(PaymentStatus.APPROVED);
      expect(order.payment.externalReference).toBe('CAJA-POS-001');
      expect(reservation.status).toBe(ReservationStatus.CONSUMED);
      expect(inventoryDetail.stock).toBe(13);
      expect(inventory.stock).toBe(13);
    });

    it('debe rechazar la entrega presencial si el cajero no confirma el pago en tienda', async () => {
      const order: Order = {
        id: 'order-pas-unpaid',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        paymentMethod: PaymentMethod.PAY_AT_STORE,
        delivery: { branchId: MOCK_BRANCH_CENTRAL.id } as any,
        payment: {
          id: 'pay-unpaid',
          orderId: 'order-pas-unpaid',
          status: PaymentStatus.PENDING,
        } as any,
      } as any;

      mockOrderRepo.manager.findOne.mockResolvedValue(order.payment);

      await expect(
        stateTransitionService.processOrderStateTransition(
          order,
          { status: OrderStatus.DELIVERED, confirmPayment: false },
          MOCK_CASHIER_USER,
          mockOrderRepo.manager,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Modalidad 3: CARD y Retiro en Sucursal', () => {
    it('debe exigir que el pago ya este APPROVED para permitir la entrega en sucursal', async () => {
      const { product, inventory, inventoryDetail } =
        createMockProductWithInventory(8, 1, MOCK_BRANCH_CENTRAL.id);

      const reservation: InventoryReservation = {
        id: 'res-card-pickup-1',
        orderId: 'order-card-pickup-1',
        productId: product.id,
        inventoryId: inventory.id,
        inventoryDetailId: inventoryDetail.id,
        quantity: 1,
        status: ReservationStatus.ACTIVE,
        branchId: MOCK_BRANCH_CENTRAL.id,
      } as any;

      const order: Order = {
        id: 'order-card-pickup-1',
        orderNumber: 'CPU30003',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        paymentMethod: PaymentMethod.CARD,
        delivery: { branchId: MOCK_BRANCH_CENTRAL.id } as any,
        payment: {
          id: 'pay-card-pickup-1',
          orderId: 'order-card-pickup-1',
          status: PaymentStatus.APPROVED,
        } as any,
        items: [{ id: 'i-1', productId: product.id, quantity: 1 } as any],
      } as any;

      mockOrderRepo.manager.createQueryBuilder.mockImplementation(
        (entityClass) => ({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([reservation]),
          getOne: jest
            .fn()
            .mockResolvedValue(
              entityClass === InventoryDetail ? inventoryDetail : inventory,
            ),
        }),
      );

      mockOrderRepo.manager.findOne.mockResolvedValue(order.payment);

      const transition =
        await stateTransitionService.processOrderStateTransition(
          order,
          { status: OrderStatus.DELIVERED },
          MOCK_CASHIER_USER,
          mockOrderRepo.manager,
        );

      expect(order.status).toBe(OrderStatus.DELIVERED);
      expect(reservation.status).toBe(ReservationStatus.CONSUMED);
      expect(inventoryDetail.stock).toBe(7);
      expect(inventory.stock).toBe(7);
    });

    it('debe rechazar retiro en sucursal si el usuario asignado pertenece a otra sucursal', async () => {
      const order: Order = {
        id: 'order-branch-mismatch',
        status: OrderStatus.READY_FOR_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
        delivery: { branchId: MOCK_BRANCH_SANTA_ANA.id } as any,
      } as any;

      await expect(
        stateTransitionService.processOrderStateTransition(
          order,
          { status: OrderStatus.DELIVERED },
          MOCK_CASHIER_USER,
          mockOrderRepo.manager,
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Escenarios de Cancelacion en 3 Momentos Criticos', () => {
    it('Momento 1: Cancelar antes de pagar debe liberar reservas y marcar pago CANCELLED sin reembolso', async () => {
      const { product, inventory } = createMockProductWithInventory(10, 2);

      const reservation: InventoryReservation = {
        id: 'res-cancel-unpaid',
        orderId: 'order-cancel-unpaid',
        status: ReservationStatus.ACTIVE,
        quantity: 2,
        inventoryId: inventory.id,
        productId: product.id,
      } as any;

      const order: Order = {
        id: 'order-cancel-unpaid',
        orderNumber: 'CAN10001',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.PICKUP,
        paymentMethod: PaymentMethod.PAY_AT_STORE,
        delivery: { branchId: MOCK_BRANCH_CENTRAL.id } as any,
      } as any;

      const payment: Payment = {
        id: 'pay-cancel-unpaid',
        orderId: 'order-cancel-unpaid',
        status: PaymentStatus.PENDING,
      } as any;

      mockOrderRepo.manager.createQueryBuilder.mockReturnValue({
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([reservation]),
        getOne: jest.fn().mockResolvedValue(inventory),
      });

      mockOrderRepo.manager.findOne.mockResolvedValue(payment);

      const result = await cancellationCoordinator.cancelOrder(
        order,
        mockOrderRepo.manager,
        MOCK_ADMIN_USER,
        'Desistimiento antes de pagar',
      );

      expect(order.status).toBe(OrderStatus.CANCELLED);
      expect(payment.status).toBe(PaymentStatus.CANCELLED);
      expect(reservation.status).toBe(ReservationStatus.RELEASED);
      expect(result.financialStatus).toBe('VOIDED');
    });

    it('Momento 2: Cancelar despues de pagar debe emitir reembolso formal y liberar stock', async () => {
      const { product, variantConfig, inventory, inventoryDetail } =
        createMockProductWithInventory(10, 1);

      const reservation: InventoryReservation = {
        id: 'res-cancel-paid',
        orderId: 'order-cancel-paid',
        status: ReservationStatus.ACTIVE,
        quantity: 1,
        inventoryId: inventory.id,
        productId: product.id,
      } as any;

      const order: Order = {
        id: 'order-cancel-paid',
        orderNumber: 'CAN20002',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        paymentMethod: PaymentMethod.CARD,
        delivery: { deliveryType: DeliveryType.HOME_DELIVERY } as any,
        items: [
          {
            id: 'item-cancel-1',
            productId: product.id,
            product,
            sku: variantConfig.sku,
            quantity: 1,
          } as any,
        ],
      } as any;

      const payment: Payment = {
        id: 'pay-cancel-paid',
        orderId: 'order-cancel-paid',
        paymentMethod: PaymentMethod.CARD,
        status: PaymentStatus.APPROVED,
        amount: '1200.00',
        externalReference: 'PAY-GW-998877',
      } as any;

      mockOrderRepo.manager.createQueryBuilder.mockImplementation(
        (entityClass: any) => ({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          update: jest.fn().mockReturnThis(),
          set: jest.fn().mockReturnThis(),
          delete: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({ affected: 1 }),
          getMany: jest.fn().mockResolvedValue([reservation]),
          getOne: jest
            .fn()
            .mockResolvedValue(
              entityClass === InventoryDetail ? inventoryDetail : inventory,
            ),
        }),
      );

      mockOrderRepo.manager.find.mockResolvedValue([inventoryDetail]);
      mockOrderRepo.manager.findOne
        .mockResolvedValueOnce(payment) // for findOne(Payment)
        .mockResolvedValueOnce(null) // for findOne(InventoryMovement) existingRestoreMovement
        .mockResolvedValueOnce(inventory); // for findOne(Inventory) in syncInventoryStockAndProduct

      const result = await cancellationCoordinator.cancelOrder(
        order,
        mockOrderRepo.manager,
        MOCK_ADMIN_USER,
        'Cliente solicita cancelacion post-pago',
        'corr-cancel-refund-1',
      );

      expect(order.status).toBe(OrderStatus.CANCELLED);
      expect(payment.status).toBe(PaymentStatus.REFUND_PENDING);
      expect(result.restoredItemsCount).toBe(1);
      expect(result.financialStatus).toBe(PaymentStatus.REFUND_PENDING);
      expect(payment.refundReference).toBeNull();
    });

    it('Momento 3: Cancelar despues de entregar debe ser terminantemente rechazado con ConflictException (409)', async () => {
      const order: Order = {
        id: 'order-already-delivered',
        orderNumber: 'DEL99999',
        status: OrderStatus.DELIVERED,
        deliveryMethod: DeliveryMethod.PICKUP,
      } as any;

      await expect(
        cancellationCoordinator.cancelOrder(
          order,
          mockOrderRepo.manager,
          MOCK_ADMIN_USER,
          'Intento invalido de cancelar pedido entregado',
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Concurrencia, Reintentos de Red e Idempotencia', () => {
    it('debe reutilizar de forma idempotente el pedido creado cuando se repite la misma Idempotency-Key', async () => {
      const validUuidKey = 'a0000000-0000-4000-8000-000000000001';
      const requestHash = (ordersService as any).generateRequestHash(
        PAY_AT_STORE_PICKUP_CHECKOUT_FIXTURE,
        MOCK_CUSTOMER_USER.id,
      );
      const existingIdempotency = {
        key: validUuidKey,
        orderId: 'order-first-call-uuid',
        requestHash,
        status: CheckoutIdempotencyStatus.COMPLETED,
        response: {
          success: true,
          data: { id: 'order-first-call-uuid', orderNumber: 'IDEM0001' },
          isIdempotentReplay: true,
        },
      };

      mockIdempotencyRepo.findOne.mockResolvedValue(existingIdempotency);

      const result = await ordersService.checkout(
        PAY_AT_STORE_PICKUP_CHECKOUT_FIXTURE,
        MOCK_CUSTOMER_USER.id,
        validUuidKey,
      );

      expect(result.success).toBe(true);
      expect(result.data.orderNumber).toBe('IDEM0001');
      expect(result.isIdempotentReplay).toBe(true);
    });

    it('debe rechazar checkout con ConflictException cuando el stock se agota concurrentemente en POS', async () => {
      const { variantConfig } = createMockProductWithInventory(
        0,
        0,
        MOCK_BRANCH_CENTRAL.id,
      );

      mockVariantConfigRepo.findOne.mockResolvedValue(variantConfig);

      mockOrderRepo.manager.createQueryBuilder.mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      });

      await expect(
        pricingService.checkoutPreview(
          PAY_AT_STORE_PICKUP_CHECKOUT_FIXTURE,
          MOCK_CUSTOMER_USER.id,
          undefined,
          mockOrderRepo.manager,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Consolidacion y Validacion de Saldos de Inventario y Movimientos', () => {
    it('debe comprobar consistencia matemática entre stock inicial, reservas consumidas y movimientos OUT', async () => {
      const initialStock = 20;
      const soldQuantity = 3;
      const { product, inventory, inventoryDetail } =
        createMockProductWithInventory(initialStock, soldQuantity);

      const reservations: InventoryReservation[] = [
        {
          id: 'res-bal-1',
          orderId: 'order-bal-1',
          productId: product.id,
          inventoryId: inventory.id,
          inventoryDetailId: inventoryDetail.id,
          quantity: soldQuantity,
          status: ReservationStatus.ACTIVE,
        } as any,
      ];

      mockOrderRepo.manager.createQueryBuilder.mockImplementation(
        (entityClass) => ({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue(reservations),
          getOne: jest
            .fn()
            .mockResolvedValue(
              entityClass === InventoryDetail ? inventoryDetail : inventory,
            ),
        }),
      );

      await inventoryCoordinator.consumeOrderReservations(
        'order-bal-1',
        mockOrderRepo.manager,
        'corr-balance-verify',
      );

      expect(inventory.stock).toBe(initialStock - soldQuantity);
      expect(inventoryDetail.stock).toBe(initialStock - soldQuantity);
      expect(reservations[0].status).toBe(ReservationStatus.CONSUMED);
    });
  });
});
