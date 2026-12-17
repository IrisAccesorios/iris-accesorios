import {
  ForbiddenException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import * as crypto from 'crypto';
import { CheckoutDto } from '../../orders/dto/checkout.dto';
import { CheckoutSource } from '../../orders/enums/checkout-source.enum';
import { DeliveryType } from '../../orders/enums/delivery-type.enum';
import { Order } from '../../orders/entities/order.entity';
import { assertNoForbiddenCardFields } from '../../orders/utils/checkout-payload-guard.util';
import { PaymentMethod } from '../enums/payment-method.enum';
import { PaymentStatus } from '../enums/payment-status.enum';
import { Payment } from '../entities/payment.entity';
import { PaymentReceipt } from '../entities/payment-receipt.entity';
import { PaymentReceiptStatus } from '../enums/payment-receipt-status.enum';
import { WompiEnvironment } from './config/wompi-env.validators';
import {
  sanitizeWompiLogPayload,
  sanitizeWompiLogString,
} from './http/wompi-log-sanitizer.util';
import { WompiWebhookController } from './controllers/wompi-webhook.controller';
import { WompiOrderReceiptService } from './services/wompi-order-receipt.service';
import { WompiReceiptRetrievalService } from './services/wompi-receipt-retrieval.service';
import { WompiStatusService } from './services/wompi-status.service';
import { WompiWebhookSignatureService } from './webhook/wompi-webhook-signature.service';

describe('BE-WOMPI-35: Pruebas Negativas de Seguridad Integral', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('bloquea acceso cruzado IDOR entre cuentas autenticadas e invitados en status y receipt', async () => {
    const guestSecretA = 'guest-token-order-A';
    const guestHashA = crypto
      .createHash('sha256')
      .update(guestSecretA)
      .digest('hex');

    const orderOwnedByA: any = {
      id: 'ord-A',
      orderNumber: 'ORD-A',
      customerId: 'customer-A',
      guestOrderAccessTokenHash: null,
    };
    const guestOrderA: any = {
      id: 'ord-GA',
      orderNumber: 'ORD-GA',
      customerId: null,
      guestOrderAccessTokenHash: guestHashA,
    };

    const makeDs = (ord: any) =>
      ({
        manager: {
          findOne: jest.fn().mockImplementation(async (cls: any) => {
            if (cls === Order) return ord;
            if (cls === Payment) {
              return {
                id: 'pay-1',
                orderId: ord.id,
                status: PaymentStatus.APPROVED,
                amount: '10.00',
              };
            }
            if (cls === PaymentReceipt) {
              return {
                id: 'rec-1',
                orderId: ord.id,
                paymentId: 'pay-1',
                status: PaymentReceiptStatus.READY,
              };
            }
            return null;
          }),
          find: jest.fn().mockResolvedValue([]),
        },
      }) as any;

    const statusSvc = new WompiStatusService(makeDs(orderOwnedByA), {} as any);
    await expect(
      statusSvc.getAuthorizedOrderPaymentStatus({
        orderNumber: 'ORD-A',
        user: { id: 'customer-B' },
        clientIp: '127.0.0.1',
      }),
    ).rejects.toThrow(ForbiddenException);

    const receiptSvc = new WompiOrderReceiptService(makeDs(guestOrderA));
    await expect(
      receiptSvc.getReceiptMetadata({
        orderIdentifier: 'ORD-GA',
        guestAccessToken: 'guest-token-order-B',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rechaza URLs SSRF y esquemas http:// en recuperación de comprobantes Wompi', async () => {
    const wompiHttp: any = {
      getComprobanteTransaccion: jest.fn().mockResolvedValue({
        content: Buffer.from(
          JSON.stringify({ urlComprobante: 'http://127.0.0.1:8080/internal' }),
        ),
        contentType: 'application/json',
        byteLength: 50,
      }),
    };
    const retrieval = new WompiReceiptRetrievalService(
      wompiHttp,
      { getTimings: () => ({ httpTimeoutMs: 5000 }) } as any,
      {
        manager: {
          findOne: jest.fn().mockResolvedValue({
            id: 'pay-1',
            status: PaymentStatus.APPROVED,
          }),
        },
      } as any,
    );

    await expect(retrieval.fetchVerifiedReceipt('tx-ssrf-1')).rejects.toThrow();
  });

  it('valida firma HMAC wompi_hash ANTES de deserializar JSON o persistir en BD cuando el body fue alterado', async () => {
    const secret = 'webhook-secret-audit';
    const sigService = new WompiWebhookSignatureService({
      getWebhookVerificationSecret: () => secret,
      getEnvironment: () => WompiEnvironment.TEST,
    } as any);
    const repo: any = { recordInboundEvent: jest.fn() };
    const controller = new WompiWebhookController(repo, sigService);

    const invalidJsonOrTamperedRaw = Buffer.from(
      '{bad-or-tampered-json',
      'utf8',
    );
    const fakeHash = 'a'.repeat(64);

    await expect(
      controller.handleWebhook({
        headers: {
          'content-type': 'application/json',
          wompi_hash: fakeHash,
        },
        rawBody: invalidJsonOrTamperedRaw,
      } as any),
    ).rejects.toThrow(UnauthorizedException);

    // Rechazado por firma (401) ANTES de parsear JSON (que sería 400) y sin persistir
    expect(repo.recordInboundEvent).not.toHaveBeenCalled();
  });

  it('rechaza payloads con campos de tarjeta/PAN/CVV/simulateSuccess o montos negativos sin permitir persistencia', async () => {
    const maliciousPayload: any = {
      source: CheckoutSource.BUY_NOW,
      items: [{ variantId: 'var-1', quantity: 1 }],
      contact: {
        fullName: 'Ana',
        email: 'ana@example.com',
        phone: '+50370001111',
      },
      delivery: { deliveryType: DeliveryType.STORE_PICKUP, branchId: 'br-1' },
      paymentMethod: PaymentMethod.WOMPI,
      cardNumber: '4111111111111111',
      cvv: '123',
      simulateSuccess: true,
    };

    expect(() => assertNoForbiddenCardFields(maliciousPayload)).toThrow();

    const dto = plainToInstance(CheckoutDto, {
      ...maliciousPayload,
      items: [{ variantId: 'not-a-uuid', quantity: -5 }],
    });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('redacta secretos y PII en logs de error y payload sanitizado', () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    const rawSecret = 'super-secret-client-secret-999';
    const sanitizedText = sanitizeWompiLogString(
      `Bearer eyJhbGciOiJIUzI1NiJ9.abc.def client_secret=${rawSecret} email=juan@example.com pan=4111111111111111 cvv=999`,
      [rawSecret],
    );

    expect(sanitizedText).not.toContain(rawSecret);
    expect(sanitizedText).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(sanitizedText).not.toContain('juan@example.com');
    expect(sanitizedText).not.toContain('4111111111111111');
    expect(sanitizedText).not.toContain('999');

    const sanitizedObj: any = sanitizeWompiLogPayload({
      client_secret: rawSecret,
      webhookSecret: 'wh-sec-123',
      pan: '4111111111111111',
      cvv: '123',
      safeField: 'ok',
    });
    expect(sanitizedObj.client_secret).toBe('[REDACTED]');
    expect(sanitizedObj.pan).toBe('[REDACTED]');
    expect(sanitizedObj.cvv).toBe('[REDACTED]');
    expect(sanitizedObj.safeField).toBe('ok');
    warnSpy.mockRestore();
  });
});
