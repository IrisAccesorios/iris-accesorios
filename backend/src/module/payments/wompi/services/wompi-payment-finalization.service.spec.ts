import { CartItem } from '../../../cart/entities/cart-item.entity';
import { Customer } from '../../../customers/entities/customer.entity';
import { InventoryReservation } from '../../../inventory/entities/inventory-reservation.entity';
import { ReservationStatus } from '../../../inventory/enums/reservation-status.enum';
import { CheckoutIdempotency } from '../../../orders/entities/checkout-idempotency.entity';
import { OrderItem } from '../../../orders/entities/order-item.entity';
import { Order } from '../../../orders/entities/order.entity';
import { CheckoutSource } from '../../../orders/enums/checkout-source.enum';
import { DeliveryMethod } from '../../../orders/enums/delivery-method.enum';
import { OrderStatus } from '../../../orders/enums/order-status.enum';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentAttemptEnvironment } from '../../enums/payment-attempt-environment.enum';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentMethod } from '../../enums/payment-method.enum';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { WompiDomainException } from '../domain/wompi-domain-errors';
import {
  PaymentTransitionOrigin,
  VerifiedWompiPaymentEvidence,
} from '../domain/wompi-domain.contracts';
import { WOMPI_OUTBOX_EVENTS } from '../domain/wompi-outbox-events.constants';
import { WompiPaymentStateMachineService } from '../domain/wompi-payment-state-machine.service';
import { WompiPaymentFinalizationService } from './wompi-payment-finalization.service';

describe('WompiPaymentFinalizationService (BE-WOMPI-25)', () => {
  const stateMachine = new WompiPaymentStateMachineService();

  const baseEvidence: VerifiedWompiPaymentEvidence = {
    source: PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
    provider: PaymentProvider.WOMPI,
    transactionId: 'tx-wmp-final-1',
    authorizationCode: 'AUTH-777',
    verifiedAmountCents: 4400,
    currency: 'USD',
    isProduction: false,
    externalLinkId: '9001',
    merchantReference: 'IRIS-ORD1-ABCD',
    verifiedAt: new Date('2026-12-15T21:15:00.000Z'),
  };

  const makeMocks = () => {
    const order: any = {
      id: 'ord-1',
      orderNumber: 'ORD1',
      status: OrderStatus.NEW,
      deliveryMethod: DeliveryMethod.HOME_DELIVERY,
      totalAmount: '44.00',
      customerId: 'cust-1',
      customerMetricsCountedAt: null,
    };
    const payment: any = {
      id: 'pay-1',
      orderId: 'ord-1',
      paymentMethod: PaymentMethod.WOMPI,
      status: PaymentStatus.PENDING,
      amount: '44.00',
      transactionId: null,
    };
    const attempt: any = {
      id: 'att-1',
      paymentId: 'pay-1',
      status: PaymentAttemptStatus.ACTIVE,
      externalLinkId: '9001',
      merchantReference: 'IRIS-ORD1-ABCD',
      environment: PaymentAttemptEnvironment.SANDBOX,
      transactionId: null,
    };
    const reservations: any[] = [
      {
        id: 'res-1',
        orderId: 'ord-1',
        status: ReservationStatus.ACTIVE,
        quantity: 2,
      },
    ];

    let lockChain = Promise.resolve();
    const dataSource: any = {
      manager: { findOne: jest.fn() },
      transaction: jest.fn(async (cb: any) => {
        const prev = lockChain;
        let release!: () => void;
        lockChain = new Promise<void>((r) => {
          release = r;
        });
        await prev;
        try {
          const tx = {
            findOne: jest.fn().mockImplementation(async (cls: any) => {
              if (cls === Order) return order;
              if (cls === Payment) return payment;
              if (cls === PaymentAttempt) return attempt;
              return null;
            }),
            find: jest.fn().mockImplementation(async (cls: any) => {
              if (cls === InventoryReservation) return reservations;
              return [];
            }),
            save: jest
              .fn()
              .mockImplementation(async (_cls: any, entity: any) => entity),
          };
          return await cb(tx);
        } finally {
          release();
        }
      }),
    };

    const inventoryCoordinator: any = {
      consumeOrderReservations: jest.fn().mockImplementation(async () => {
        reservations[0].status = ReservationStatus.CONSUMED;
        return { consumedCount: 1 };
      }),
      handleLateWompiApproval: jest.fn().mockResolvedValue({
        incidentRecorded: true,
        stockOversold: false,
        simulatedRefund: false,
      }),
    };

    const stateTransitionService: any = {
      processOrderStateTransition: jest
        .fn()
        .mockImplementation(async (ord: any, dto: any) => {
          ord.status = dto.status;
          return { order: ord, oldStatus: OrderStatus.NEW, isNoOp: false };
        }),
    };

    const outboxService: any = {
      enqueue: jest.fn().mockResolvedValue({ id: 'outbox-1' }),
      processPendingEvents: jest.fn().mockResolvedValue(undefined),
    };

    const wompiConfig: any = {
      getExpectedEstaProductivo: jest.fn().mockReturnValue(false),
    };

    const service = new WompiPaymentFinalizationService(
      dataSource,
      stateMachine,
      {} as any,
      {} as any,
      wompiConfig,
      inventoryCoordinator,
      stateTransitionService,
      outboxService,
    );

    return {
      service,
      order,
      payment,
      attempt,
      reservations,
      dataSource,
      inventoryCoordinator,
      stateTransitionService,
      outboxService,
    };
  };

  it('ante dos finalizaciones concurrentes, una aprueba, consume reserva y emite Outbox una vez; la otra es idempotente', async () => {
    const {
      service,
      order,
      payment,
      inventoryCoordinator,
      stateTransitionService,
      outboxService,
    } = makeMocks();

    const [r1, r2] = await Promise.all([
      service.finalizeVerifiedPayment({
        orderId: 'ord-1',
        paymentId: 'pay-1',
        paymentAttemptId: 'att-1',
        evidence: baseEvidence,
      }),
      service.finalizeVerifiedPayment({
        orderId: 'ord-1',
        paymentId: 'pay-1',
        paymentAttemptId: 'att-1',
        evidence: baseEvidence,
      }),
    ]);

    expect([r1.alreadyFinalized, r2.alreadyFinalized].sort()).toEqual([
      false,
      true,
    ]);
    expect(r1.stockCommitted || r2.stockCommitted).toBe(true);
    expect(payment.status).toBe(PaymentStatus.APPROVED);
    expect(order.status).toBe(OrderStatus.PENDING);
    expect(inventoryCoordinator.consumeOrderReservations).toHaveBeenCalledTimes(
      1,
    );
    expect(
      stateTransitionService.processOrderStateTransition,
    ).toHaveBeenCalledTimes(1);
    expect(outboxService.enqueue).toHaveBeenCalledTimes(1);
    expect(outboxService.enqueue).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        eventType: WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_APPROVED,
      }),
    );
  });

  it('prohíbe finalizar desde BROWSER_REDIRECT y rechaza pertenencia cruzada de orden o discrepancia de monto', async () => {
    const { service, payment } = makeMocks();

    await expect(
      service.finalizeVerifiedPayment({
        orderId: 'ord-1',
        paymentId: 'pay-1',
        paymentAttemptId: 'att-1',
        evidence: {
          ...baseEvidence,
          source: PaymentTransitionOrigin.BROWSER_REDIRECT as any,
        },
      }),
    ).rejects.toThrow(WompiDomainException);

    // Pertenencia a otra orden
    payment.orderId = 'ord-otra';
    await expect(
      service.finalizeVerifiedPayment({
        orderId: 'ord-1',
        paymentId: 'pay-1',
        paymentAttemptId: 'att-1',
        evidence: baseEvidence,
      }),
    ).rejects.toThrow(WompiDomainException);

    // Discrepancia de monto
    payment.orderId = 'ord-1';
    await expect(
      service.finalizeVerifiedPayment({
        orderId: 'ord-1',
        paymentId: 'pay-1',
        paymentAttemptId: 'att-1',
        evidence: { ...baseEvidence, verifiedAmountCents: 4399 },
      }),
    ).rejects.toThrow(WompiDomainException);
  });

  it('propaga error para rollback completo si falla consumo de reservas o Outbox', async () => {
    const { service, outboxService } = makeMocks();
    outboxService.enqueue.mockRejectedValueOnce(
      new Error('Outbox write failed'),
    );

    await expect(
      service.finalizeVerifiedPayment({
        orderId: 'ord-1',
        paymentId: 'pay-1',
        paymentAttemptId: 'att-1',
        evidence: baseEvidence,
      }),
    ).rejects.toThrow('Outbox write failed');
  });

  it('registra incidencia sin sobreventa cuando la orden ya fue CANCELLED o la reserva expiró', async () => {
    const {
      service,
      order,
      reservations,
      inventoryCoordinator,
      stateTransitionService,
    } = makeMocks();
    order.status = OrderStatus.CANCELLED;
    reservations[0].status = ReservationStatus.EXPIRED;

    const result = await service.finalizeVerifiedPayment({
      orderId: 'ord-1',
      paymentId: 'pay-1',
      paymentAttemptId: 'att-1',
      evidence: baseEvidence,
    });

    expect(result.stockCommitted).toBe(false);
    expect(inventoryCoordinator.handleLateWompiApproval).toHaveBeenCalledTimes(
      1,
    );
    expect(
      inventoryCoordinator.consumeOrderReservations,
    ).not.toHaveBeenCalled();
    expect(
      stateTransitionService.processOrderStateTransition,
    ).not.toHaveBeenCalled();
  });

  it('respeta modalidad PICKUP y HOME_DELIVERY al transicionar la orden', async () => {
    const { service, order, stateTransitionService } = makeMocks();
    order.deliveryMethod = DeliveryMethod.PICKUP;

    await service.finalizeVerifiedPayment({
      orderId: 'ord-1',
      paymentId: 'pay-1',
      paymentAttemptId: 'att-1',
      evidence: baseEvidence,
    });

    expect(
      stateTransitionService.processOrderStateTransition,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ deliveryMethod: DeliveryMethod.PICKUP }),
      expect.objectContaining({ status: OrderStatus.PENDING }),
      expect.anything(),
      expect.anything(),
    );
  });

  describe('BE-WOMPI-26: Métricas idempotentes, vaciado selectivo de carrito y Outbox post-commit', () => {
    it('actualiza totalSpent y totalOrders una sola vez con customerMetricsCountedAt y dispara processPendingEvents post-commit', async () => {
      const customer: any = {
        id: 'cust-1',
        totalOrders: 2,
        totalSpent: '100.00',
        lastOrderAt: null,
      };
      const order: any = {
        id: 'ord-m1',
        orderNumber: 'ORD-M1',
        status: OrderStatus.NEW,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        totalAmount: '44.00',
        customerId: 'cust-1',
        customerMetricsCountedAt: null,
        createdAt: new Date('2026-12-15T20:00:00.000Z'),
      };
      const payment: any = {
        id: 'pay-m1',
        orderId: 'ord-m1',
        paymentMethod: PaymentMethod.WOMPI,
        status: PaymentStatus.PENDING,
        amount: '44.00',
        transactionId: null,
      };
      const attempt: any = {
        id: 'att-m1',
        paymentId: 'pay-m1',
        status: PaymentAttemptStatus.ACTIVE,
        externalLinkId: '9001',
        merchantReference: 'IRIS-ORD1-ABCD',
        environment: PaymentAttemptEnvironment.SANDBOX,
        expiresAt: new Date('2026-12-15T22:00:00.000Z'),
      };
      const reservations: any[] = [
        {
          id: 'res-m1',
          orderId: 'ord-m1',
          status: ReservationStatus.ACTIVE,
          quantity: 1,
        },
      ];

      const dataSource: any = {
        transaction: jest.fn(async (cb: any) =>
          cb({
            findOne: jest.fn().mockImplementation(async (cls: any) => {
              if (cls === Order) return order;
              if (cls === Payment) return payment;
              if (cls === PaymentAttempt) return attempt;
              if (cls === Customer) return customer;
              return null;
            }),
            find: jest.fn().mockImplementation(async (cls: any) => {
              if (cls === InventoryReservation) return reservations;
              return [];
            }),
            save: jest.fn().mockImplementation(async (_cls: any, e: any) => e),
          }),
        ),
      };

      const outboxService: any = {
        enqueue: jest.fn().mockResolvedValue({ id: 'outbox-m1' }),
        processPendingEvents: jest.fn().mockResolvedValue(undefined),
      };

      const service = new WompiPaymentFinalizationService(
        dataSource,
        stateMachine,
        {} as any,
        {} as any,
        { getExpectedEstaProductivo: () => false } as any,
        {
          consumeOrderReservations: jest.fn().mockImplementation(async () => {
            reservations[0].status = ReservationStatus.CONSUMED;
            return { consumedCount: 1 };
          }),
        } as any,
        {
          processOrderStateTransition: jest
            .fn()
            .mockImplementation(async (o: any, dto: any) => {
              o.status = dto.status;
              return { order: o, oldStatus: OrderStatus.NEW, isNoOp: false };
            }),
        } as any,
        outboxService,
      );

      const res1 = await service.finalizeVerifiedPayment({
        orderId: 'ord-m1',
        paymentId: 'pay-m1',
        paymentAttemptId: 'att-m1',
        evidence: baseEvidence,
      });

      expect(res1.metricsCounted).toBe(true);
      expect(customer.totalOrders).toBe(3);
      expect(customer.totalSpent).toBe('144.00');
      expect(order.customerMetricsCountedAt).toBeInstanceOf(Date);
      expect(outboxService.processPendingEvents).toHaveBeenCalledTimes(1);

      // Reenvío idempotente: no vuelve a incrementar métricas ni a disparar Outbox
      const res2 = await service.finalizeVerifiedPayment({
        orderId: 'ord-m1',
        paymentId: 'pay-m1',
        paymentAttemptId: 'att-m1',
        evidence: baseEvidence,
      });
      expect(res2.alreadyFinalized).toBe(true);
      expect(customer.totalOrders).toBe(3);
      expect(customer.totalSpent).toBe('144.00');
      expect(outboxService.processPendingEvents).toHaveBeenCalledTimes(1);
    });

    it('en CheckoutSource.CART elimina/descuenta solo lo del snapshot y conserva ítems añadidos después; en BUY_NOW no altera el carrito', async () => {
      const cartItemPurchasedPartial: any = {
        id: 'ci-1',
        variantId: 'var-1',
        quantity: 5,
      };
      const cartItemPurchasedExact: any = {
        id: 'ci-2',
        variantId: 'var-2',
        quantity: 1,
      };
      const cartItemAddedLater: any = {
        id: 'ci-3',
        variantId: 'var-extra',
        quantity: 2,
      };
      const cartItems = [
        cartItemPurchasedPartial,
        cartItemPurchasedExact,
        cartItemAddedLater,
      ];

      const idempRecord: any = {
        id: 'idemp-1',
        orderId: 'ord-cart-1',
        source: CheckoutSource.CART,
        cartId: 'cart-1',
        cartSnapshot: [
          { variantId: 'var-1', quantity: 2 },
          { variantId: 'var-2', quantity: 1 },
        ],
      };

      const order: any = {
        id: 'ord-cart-1',
        orderNumber: 'ORD-C1',
        status: OrderStatus.NEW,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        totalAmount: '44.00',
        customerId: null,
        items: [
          { variantId: 'var-1', quantity: 2 },
          { variantId: 'var-2', quantity: 1 },
        ],
      };
      const payment: any = {
        id: 'pay-c1',
        orderId: 'ord-cart-1',
        paymentMethod: PaymentMethod.WOMPI,
        status: PaymentStatus.PENDING,
        amount: '44.00',
      };
      const attempt: any = {
        id: 'att-c1',
        paymentId: 'pay-c1',
        status: PaymentAttemptStatus.ACTIVE,
        externalLinkId: '9001',
        merchantReference: 'IRIS-ORD1-ABCD',
        environment: PaymentAttemptEnvironment.SANDBOX,
        expiresAt: new Date('2026-12-15T22:00:00.000Z'),
      };
      const reservations: any[] = [
        {
          id: 'res-c1',
          orderId: 'ord-cart-1',
          status: ReservationStatus.ACTIVE,
          quantity: 3,
        },
      ];

      const deleteMock = jest.fn().mockResolvedValue({ affected: 1 });
      const saveMock = jest
        .fn()
        .mockImplementation(async (_cls: any, e: any) => e);

      const dataSource: any = {
        transaction: jest.fn(async (cb: any) =>
          cb({
            findOne: jest.fn().mockImplementation(async (cls: any) => {
              if (cls === Order) return order;
              if (cls === Payment) return payment;
              if (cls === PaymentAttempt) return attempt;
              if (cls === CheckoutIdempotency) return idempRecord;
              return null;
            }),
            find: jest.fn().mockImplementation(async (cls: any) => {
              if (cls === InventoryReservation) return reservations;
              if (cls === CartItem) return cartItems;
              if (cls === OrderItem) return order.items;
              return [];
            }),
            save: saveMock,
            delete: deleteMock,
          }),
        ),
      };

      const service = new WompiPaymentFinalizationService(
        dataSource,
        stateMachine,
        {} as any,
        {} as any,
        { getExpectedEstaProductivo: () => false } as any,
        {
          consumeOrderReservations: jest
            .fn()
            .mockResolvedValue({ consumedCount: 1 }),
        } as any,
        {
          processOrderStateTransition: jest
            .fn()
            .mockResolvedValue({ isNoOp: false }),
        } as any,
        {
          enqueue: jest.fn(),
          processPendingEvents: jest.fn().mockResolvedValue(undefined),
        } as any,
      );

      await service.finalizeVerifiedPayment({
        orderId: 'ord-cart-1',
        paymentId: 'pay-c1',
        paymentAttemptId: 'att-c1',
        evidence: baseEvidence,
      });

      // var-1 bajó de 5 a 3 (no se borró)
      expect(cartItemPurchasedPartial.quantity).toBe(3);
      // var-2 (cantidad exacta 1) se eliminó
      expect(deleteMock).toHaveBeenCalledWith(CartItem, { id: 'ci-2' });
      // var-extra agregado mientras el pago estaba pendiente quedó intacto
      expect(cartItemAddedLater.quantity).toBe(2);
      expect(deleteMock).toHaveBeenCalledTimes(1);

      // En BUY_NOW no debe tocar CartItem
      deleteMock.mockClear();
      idempRecord.source = CheckoutSource.BUY_NOW;
      idempRecord.cartId = 'cart-should-not-touch';
      payment.status = PaymentStatus.PENDING;
      payment.transactionId = null;
      order.status = OrderStatus.NEW;
      attempt.status = PaymentAttemptStatus.ACTIVE;

      await service.finalizeVerifiedPayment({
        orderId: 'ord-cart-1',
        paymentId: 'pay-c1',
        paymentAttemptId: 'att-c1',
        evidence: baseEvidence,
      });
      expect(deleteMock).not.toHaveBeenCalled();
    });
  });
});
