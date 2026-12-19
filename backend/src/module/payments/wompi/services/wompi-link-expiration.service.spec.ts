import { OrderStatus } from '../../../orders/enums/order-status.enum';
import { Order } from '../../../orders/entities/order.entity';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentAttemptEnvironment } from '../../enums/payment-attempt-environment.enum';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentMethod } from '../../enums/payment-method.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { PaymentTransitionOrigin } from '../domain/wompi-domain.contracts';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { WompiLinkExpirationService } from './wompi-link-expiration.service';

describe('WompiLinkExpirationService (BE-WOMPI-28)', () => {
  const utcNow = new Date('2026-12-16T23:00:00.000Z');
  const expiredAt = new Date('2026-12-16T22:45:00.000Z');

  const makeDeps = (overrides?: {
    orderStatus?: OrderStatus;
    attemptStatus?: PaymentAttemptStatus;
  }) => {
    const attempt: any = {
      id: 'att-exp-1',
      paymentId: 'pay-exp-1',
      status: overrides?.attemptStatus ?? PaymentAttemptStatus.ACTIVE,
      externalLinkId: '9001',
      merchantReference: 'IRIS-ORD-EXP-1',
      environment: PaymentAttemptEnvironment.SANDBOX,
      expiresAt: expiredAt,
      transactionId: null,
    };
    const payment: any = {
      id: 'pay-exp-1',
      orderId: 'ord-exp-1',
      paymentMethod: PaymentMethod.WOMPI,
      status: PaymentStatus.PENDING,
      amount: '44.00',
      currency: 'USD',
    };
    const order: any = {
      id: 'ord-exp-1',
      orderNumber: 'ORD-EXP-1',
      status: overrides?.orderStatus ?? OrderStatus.NEW,
      totalAmount: '44.00',
    };

    const attemptRepo: any = {
      transitionStatus: jest
        .fn()
        .mockImplementation(async (_id: string, input: any) => {
          attempt.status = input.toStatus;
          return attempt;
        }),
    };
    const wompiHttp: any = {
      getEnlacePago: jest
        .fn()
        .mockResolvedValue({ idEnlace: 9001, estaActivo: true }),
      disableEnlacePago: jest.fn().mockResolvedValue({
        idEnlace: 9001,
        estaActivo: false,
        desactivado: true,
      }),
    };
    const verifier: any = {
      verifyTransaction: jest.fn(),
    };
    const wompiConfig: any = {
      getExpectedEstaProductivo: jest.fn().mockReturnValue(false),
    };
    const dataSource: any = {
      manager: {
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === PaymentAttempt) return attempt;
          if (cls === Payment) return payment;
          if (cls === Order) return order;
          return null;
        }),
      },
    };
    const inventoryCoordinator: any = {
      releaseOrderReservations: jest
        .fn()
        .mockResolvedValue({ releasedCount: 1 }),
      handleLateWompiApproval: jest.fn().mockResolvedValue({
        incidentRecorded: true,
        stockOversold: false,
        simulatedRefund: false,
      }),
    };
    const finalizationPort: any = {
      finalizeFromGatewayNotification: jest.fn().mockResolvedValue({
        orderId: 'ord-exp-1',
        paymentId: 'pay-exp-1',
        paymentStatus: PaymentStatus.APPROVED,
        alreadyFinalized: false,
      }),
    };

    const service = new WompiLinkExpirationService(
      attemptRepo,
      wompiHttp,
      verifier,
      wompiConfig,
      dataSource,
      inventoryCoordinator,
      finalizationPort,
      { now: () => utcNow },
    );

    return {
      service,
      attempt,
      payment,
      order,
      attemptRepo,
      wompiHttp,
      verifier,
      inventoryCoordinator,
      finalizationPort,
    };
  };

  it('si el cliente alcanzó a pagar justo antes del vencimiento, concilia y finaliza en lugar de expirar o liberar reservas', async () => {
    const {
      service,
      attemptRepo,
      wompiHttp,
      verifier,
      inventoryCoordinator,
      finalizationPort,
    } = makeDeps();

    wompiHttp.getEnlacePago.mockResolvedValueOnce({
      idEnlace: 9001,
      idTransaccion: 'tx-just-in-time-1',
    });
    verifier.verifyTransaction.mockResolvedValueOnce({
      approved: true,
      status: 'APPROVED',
      transactionId: 'tx-just-in-time-1',
      authorizationCode: 'AUTH-JIT-1',
      verifiedAmountCents: 4400,
      issuedAt: expiredAt,
      evidence: {
        source: PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API,
        transactionId: 'tx-just-in-time-1',
      },
    });

    const res = await service.expireOrDeactivateAttempt('att-exp-1', {
      targetStatus: PaymentAttemptStatus.EXPIRED,
    });

    expect(res.outcome).toBe('RECOVERED_APPROVED');
    expect(res.reservationsReleased).toBe(false);
    expect(
      finalizationPort.finalizeFromGatewayNotification,
    ).toHaveBeenCalledTimes(1);
    expect(wompiHttp.disableEnlacePago).not.toHaveBeenCalled();
    expect(
      inventoryCoordinator.releaseOrderReservations,
    ).not.toHaveBeenCalled();
    expect(attemptRepo.transitionStatus).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toStatus: PaymentAttemptStatus.EXPIRED }),
    );
  });

  it('ante fallo de transporte al conciliar o desactivar, pasa a UNKNOWN sin liberar stock ni marcar EXPIRED/DISABLED', async () => {
    const { service, attemptRepo, wompiHttp, inventoryCoordinator } =
      makeDeps();

    wompiHttp.getEnlacePago.mockResolvedValueOnce({
      idEnlace: 9001,
      estaActivo: true,
    });
    wompiHttp.disableEnlacePago.mockRejectedValueOnce(
      new WompiApiError(
        WompiApiErrorCode.WOMPI_TIMEOUT,
        'Timeout PUT /desactivar',
        {
          retryable: true,
          ambiguous: true,
        },
      ),
    );

    const res = await service.expireOrDeactivateAttempt('att-exp-1', {
      targetStatus: PaymentAttemptStatus.EXPIRED,
    });

    expect(res.outcome).toBe('UNCERTAIN_TRANSPORT_ERROR');
    expect(res.reservationsReleased).toBe(false);
    expect(
      inventoryCoordinator.releaseOrderReservations,
    ).not.toHaveBeenCalled();
    expect(attemptRepo.transitionStatus).toHaveBeenCalledWith(
      'att-exp-1',
      expect.objectContaining({ toStatus: PaymentAttemptStatus.UNKNOWN }),
    );
  });

  it('tras desactivación exitosa sin cobro, marca EXPIRED/DISABLED y libera reservas de forma segura', async () => {
    const { service, attemptRepo, wompiHttp, inventoryCoordinator } =
      makeDeps();

    const res = await service.expireOrDeactivateAttempt('att-exp-1', {
      targetStatus: PaymentAttemptStatus.EXPIRED,
    });

    expect(res.outcome).toBe('EXPIRED');
    expect(res.reservationsReleased).toBe(true);
    expect(wompiHttp.disableEnlacePago).toHaveBeenCalledWith('9001');
    expect(attemptRepo.transitionStatus).toHaveBeenCalledWith(
      'att-exp-1',
      expect.objectContaining({ toStatus: PaymentAttemptStatus.EXPIRED }),
    );
    expect(inventoryCoordinator.releaseOrderReservations).toHaveBeenCalledWith(
      'ord-exp-1',
      undefined,
      expect.any(String),
    );
  });

  it('detecta pago tardío sobre orden ya CANCELLED y registra incidencia financiera sin sobre-vender', async () => {
    const {
      service,
      wompiHttp,
      verifier,
      inventoryCoordinator,
      finalizationPort,
    } = makeDeps({ orderStatus: OrderStatus.CANCELLED });

    wompiHttp.getEnlacePago.mockResolvedValueOnce({
      idEnlace: 9001,
      idTransaccion: 'tx-late-ord-cancelled',
    });
    verifier.verifyTransaction.mockResolvedValueOnce({
      approved: true,
      status: 'APPROVED',
      transactionId: 'tx-late-ord-cancelled',
      authorizationCode: 'AUTH-LATE',
      verifiedAmountCents: 4400,
      issuedAt: utcNow,
      evidence: {
        source: PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API,
        transactionId: 'tx-late-ord-cancelled',
      },
    });

    const res = await service.expireOrDeactivateAttempt('att-exp-1', {
      targetStatus: PaymentAttemptStatus.DISABLED,
    });

    expect(res.outcome).toBe('LATE_PAYMENT_INCIDENT');
    expect(res.reservationsReleased).toBe(false);
    expect(inventoryCoordinator.handleLateWompiApproval).toHaveBeenCalledTimes(
      1,
    );
    expect(
      finalizationPort.finalizeFromGatewayNotification,
    ).not.toHaveBeenCalled();
  });
});
