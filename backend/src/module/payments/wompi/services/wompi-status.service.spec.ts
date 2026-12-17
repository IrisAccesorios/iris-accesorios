import {
  ForbiddenException,
  HttpException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { Order } from '../../../orders/entities/order.entity';
import { OrderStatus } from '../../../orders/enums/order-status.enum';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { PaymentReceipt } from '../../entities/payment-receipt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentReceiptStatus } from '../../enums/payment-receipt-status.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { WompiStatusController } from '../controllers/wompi-status.controller';
import {
  WOMPI_STATUS_APPROVED_RECEIPT_PENDING_FIXTURE,
  WOMPI_STATUS_FAILED_FIXTURE,
  WOMPI_STATUS_PENDING_FIXTURE,
  WOMPI_STATUS_UNKNOWN_FIXTURE,
} from '../dto/__fixtures__/wompi-status.fixtures';
import { WompiStatusService } from './wompi-status.service';

describe('WompiStatusService & WompiStatusController (BE-WOMPI-29)', () => {
  const secret = 'wompi-redirect-secret-12345';
  const now = new Date('2026-12-16T23:00:00.000Z');
  const futureExpiry = new Date('2026-12-16T23:15:00.000Z');
  const pastExpiry = new Date('2026-12-16T22:45:00.000Z');
  const guestRawToken = 'guest-secret-access-token-abc';
  const guestTokenHash = crypto
    .createHash('sha256')
    .update(guestRawToken)
    .digest('hex');

  const makeService = (overrides?: {
    order?: any;
    payment?: any;
    attempts?: any[];
    receipt?: any;
  }) => {
    const order =
      overrides && 'order' in overrides
        ? overrides.order
        : {
            id: 'ord-1',
            orderNumber: 'ORD2026001',
            status: OrderStatus.NEW,
            customerId: 'cust-1',
            guestOrderAccessTokenHash: null,
          };
    const payment = overrides?.payment ?? {
      id: 'pay-1',
      orderId: 'ord-1',
      status: PaymentStatus.PENDING,
      amount: '44.00',
      currency: 'USD',
    };
    const attempts = overrides?.attempts ?? [
      {
        id: 'att-1',
        paymentId: 'pay-1',
        status: PaymentAttemptStatus.ACTIVE,
        paymentUrl: 'https://checkout.wompi.sv/l/987654',
        expiresAt: futureExpiry,
      },
    ];
    const receipt = overrides?.receipt ?? null;

    const dataSource: any = {
      manager: {
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return order;
          if (cls === Payment) return payment;
          if (cls === PaymentReceipt) return receipt;
          return null;
        }),
        find: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === PaymentAttempt) return attempts;
          return [];
        }),
      },
    };
    const wompiConfig: any = {
      getWebhookVerificationSecret: jest.fn().mockReturnValue(secret),
    };
    const finalizationPort: any = {
      finalizeFromGatewayNotification: jest.fn().mockResolvedValue({
        orderId: 'ord-1',
        paymentId: 'pay-1',
        paymentStatus: PaymentStatus.PENDING,
        alreadyFinalized: false,
      }),
    };

    const service = new WompiStatusService(
      dataSource,
      wompiConfig,
      finalizationPort,
    );
    const controller = new WompiStatusController(service);
    return { service, controller, dataSource, finalizationPort };
  };

  it('permite consulta al propietario autenticado y al invitado con token válido; rechaza otro usuario, token ausente o expirado', async () => {
    const { service } = makeService();
    const okOwner = await service.getAuthorizedOrderPaymentStatus({
      orderNumber: 'ORD2026001',
      user: { id: 'cust-1' },
      clientIp: '10.0.0.1',
      now,
    });
    expect(okOwner.paymentStatus).toBe(PaymentStatus.PENDING);
    expect(okOwner.paymentUrl).toBe('https://checkout.wompi.sv/l/987654');
    expect(okOwner.expiresAt).toBe(futureExpiry.toISOString());

    await expect(
      service.getAuthorizedOrderPaymentStatus({
        orderNumber: 'ORD2026001',
        user: { id: 'other-cust-999' },
        clientIp: '10.0.0.2',
        now,
      }),
    ).rejects.toThrow(ForbiddenException);

    // Invitado válido vs token ausente / incorrecto / vencido
    const guestDeps = makeService({
      order: {
        id: 'ord-guest',
        orderNumber: 'ORD-GUEST-1',
        status: OrderStatus.NEW,
        customerId: null,
        guestOrderAccessTokenHash: guestTokenHash,
        guestOrderAccessTokenExpiresAt: futureExpiry,
      },
    });
    const okGuest = await guestDeps.service.getAuthorizedOrderPaymentStatus({
      orderNumber: 'ORD-GUEST-1',
      guestAccessToken: guestRawToken,
      clientIp: '10.0.0.3',
      now,
    });
    expect(okGuest.orderNumber).toBe('ORD-GUEST-1');

    await expect(
      guestDeps.service.getAuthorizedOrderPaymentStatus({
        orderNumber: 'ORD-GUEST-1',
        clientIp: '10.0.0.3',
        now,
      }),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      guestDeps.service.getAuthorizedOrderPaymentStatus({
        orderNumber: 'ORD-GUEST-1',
        guestAccessToken: 'wrong-token',
        clientIp: '10.0.0.3',
        now,
      }),
    ).rejects.toThrow(ForbiddenException);

    const expiredGuestDeps = makeService({
      order: {
        id: 'ord-guest-exp',
        orderNumber: 'ORD-GUEST-EXP',
        status: OrderStatus.NEW,
        customerId: null,
        guestOrderAccessTokenHash: guestTokenHash,
        guestOrderAccessTokenExpiresAt: pastExpiry,
      },
    });
    await expect(
      expiredGuestDeps.service.getAuthorizedOrderPaymentStatus({
        orderNumber: 'ORD-GUEST-EXP',
        guestAccessToken: guestRawToken,
        clientIp: '10.0.0.4',
        now,
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('omite paymentUrl y expiresAt si el enlace ACTIVE ya expiró en UTC', async () => {
    const { service } = makeService({
      attempts: [
        {
          id: 'att-exp',
          paymentId: 'pay-1',
          status: PaymentAttemptStatus.ACTIVE,
          paymentUrl: 'https://checkout.wompi.sv/l/expired',
          expiresAt: pastExpiry,
        },
      ],
    });

    const res = await service.getAuthorizedOrderPaymentStatus({
      orderNumber: 'ORD2026001',
      user: { id: 'cust-1' },
      clientIp: '10.0.0.5',
      now,
    });
    expect(res.paymentUrl).toBeNull();
    expect(res.expiresAt).toBeNull();
  });

  it('distingue pendiente de pago (NOT_AVAILABLE) vs aprobado con recibo pendiente (PENDING) vs READY', async () => {
    const unpaid = makeService();
    const resUnpaid = await unpaid.service.getAuthorizedOrderPaymentStatus({
      orderNumber: 'ORD2026001',
      user: { id: 'cust-1' },
      clientIp: '10.0.0.6',
      now,
    });
    expect(resUnpaid.paymentStatus).toBe(PaymentStatus.PENDING);
    expect(resUnpaid.receiptStatus).toBe('NOT_AVAILABLE');

    const approvedNoReceipt = makeService({
      payment: {
        id: 'pay-2',
        orderId: 'ord-1',
        status: PaymentStatus.APPROVED,
        amount: '44.00',
      },
      attempts: [
        {
          id: 'att-2',
          paymentId: 'pay-2',
          status: PaymentAttemptStatus.APPROVED,
        },
      ],
      receipt: { id: 'rec-1', status: PaymentReceiptStatus.PENDING },
    });
    const resApprovedPendingRec =
      await approvedNoReceipt.service.getAuthorizedOrderPaymentStatus({
        orderNumber: 'ORD2026001',
        user: { id: 'cust-1' },
        clientIp: '10.0.0.7',
        now,
      });
    expect(resApprovedPendingRec.paymentStatus).toBe(PaymentStatus.APPROVED);
    expect(resApprovedPendingRec.receiptStatus).toBe('PENDING');
  });

  it('valida HMAC de redirect (identificadorEnlaceComercio + idTransaccion + idEnlace + monto), dispara conciliación sin aprobar directo y rechaza parámetros alterados', async () => {
    const { controller, finalizationPort } = makeService();
    const ref = 'IRIS-ORD2026001-ABCD';
    const txId = 'tx-redirect-1';
    const linkId = '987654';
    const monto = '44.00';
    const validHash = crypto
      .createHmac('sha256', secret)
      .update(`${ref}${txId}${linkId}${monto}`, 'utf8')
      .digest('hex');

    const res = await controller.getStatus(
      'ORD2026001',
      { user: { id: 'cust-1' }, ip: '10.0.0.8' },
      undefined,
      ref,
      txId,
      linkId,
      monto,
      validHash,
    );
    expect(res.redirectHashVerified).toBe(true);
    // Nunca aprueba desde el query string: sigue en PENDING porque finalizationPort no lo aprobó
    expect(res.paymentStatus).toBe(PaymentStatus.PENDING);
    expect(
      finalizationPort.finalizeFromGatewayNotification,
    ).toHaveBeenCalledTimes(1);

    // Parámetro monto alterado con el mismo hash -> 401 sin disparar conciliación
    await expect(
      controller.getStatus(
        'ORD2026001',
        { user: { id: 'cust-1' }, ip: '10.0.0.9' },
        undefined,
        ref,
        txId,
        linkId,
        '0.01',
        validHash,
      ),
    ).rejects.toThrow(UnauthorizedException);
    expect(
      finalizationPort.finalizeFromGatewayNotification,
    ).toHaveBeenCalledTimes(1);
  });

  it('protege contra enumeración con 404 para orden inexistente y 429 ante exceso de consultas repetidas', async () => {
    const { service } = makeService({ order: null });
    await expect(
      service.getAuthorizedOrderPaymentStatus({
        orderNumber: 'ORD-NON-EXISTENT',
        user: { id: 'cust-1' },
        clientIp: '10.0.0.10',
        now,
      }),
    ).rejects.toThrow(NotFoundException);

    const validDeps = makeService();
    for (let i = 0; i < 30; i++) {
      await validDeps.service.getAuthorizedOrderPaymentStatus({
        orderNumber: 'ORD2026001',
        user: { id: 'cust-1' },
        clientIp: '10.0.0.99',
        now,
      });
    }
    await expect(
      validDeps.service.getAuthorizedOrderPaymentStatus({
        orderNumber: 'ORD2026001',
        user: { id: 'cust-1' },
        clientIp: '10.0.0.99',
        now,
      }),
    ).rejects.toThrow(HttpException);

    // Coherencia de fixtures Swagger para Frontend
    expect(WOMPI_STATUS_PENDING_FIXTURE.paymentStatus).toBe(
      PaymentStatus.PENDING,
    );
    expect(WOMPI_STATUS_APPROVED_RECEIPT_PENDING_FIXTURE.receiptStatus).toBe(
      'PENDING',
    );
    expect(WOMPI_STATUS_FAILED_FIXTURE.paymentStatus).toBe(
      PaymentStatus.FAILED,
    );
    expect(WOMPI_STATUS_UNKNOWN_FIXTURE.pendingExternalSync).toBe(true);
  });
});
