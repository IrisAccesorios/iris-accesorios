import { InventoryReservation } from '../../../inventory/entities/inventory-reservation.entity';
import { ReservationStatus } from '../../../inventory/enums/reservation-status.enum';
import { Order } from '../../../orders/entities/order.entity';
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
      { id: 'res-1', orderId: 'ord-1', status: ReservationStatus.ACTIVE, quantity: 2 },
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
            save: jest.fn().mockImplementation(async (_cls: any, entity: any) => entity),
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
      processOrderStateTransition: jest.fn().mockImplementation(async (ord: any, dto: any) => {
        ord.status = dto.status;
        return { order: ord, oldStatus: OrderStatus.NEW, isNoOp: false };
      }),
    };

    const outboxService: any = {
      enqueue: jest.fn().mockResolvedValue({ id: 'outbox-1' }),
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

    expect([r1.alreadyFinalized, r2.alreadyFinalized].sort()).toEqual([false, true]);
    expect(r1.stockCommitted || r2.stockCommitted).toBe(true);
    expect(payment.status).toBe(PaymentStatus.APPROVED);
    expect(order.status).toBe(OrderStatus.PENDING);
    expect(inventoryCoordinator.consumeOrderReservations).toHaveBeenCalledTimes(1);
    expect(stateTransitionService.processOrderStateTransition).toHaveBeenCalledTimes(1);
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
    outboxService.enqueue.mockRejectedValueOnce(new Error('Outbox write failed'));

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
    expect(inventoryCoordinator.handleLateWompiApproval).toHaveBeenCalledTimes(1);
    expect(inventoryCoordinator.consumeOrderReservations).not.toHaveBeenCalled();
    expect(stateTransitionService.processOrderStateTransition).not.toHaveBeenCalled();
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

    expect(stateTransitionService.processOrderStateTransition).toHaveBeenCalledWith(
      expect.objectContaining({ deliveryMethod: DeliveryMethod.PICKUP }),
      expect.objectContaining({ status: OrderStatus.PENDING }),
      expect.anything(),
      expect.anything(),
    );
  });
});
