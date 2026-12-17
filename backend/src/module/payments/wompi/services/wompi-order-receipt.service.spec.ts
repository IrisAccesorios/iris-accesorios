import {
  ConflictException,
  ForbiddenException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { Order } from '../../../orders/entities/order.entity';
import { OrdersController } from '../../../orders/orders.controller';
import { PaymentReceipt } from '../../entities/payment-receipt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentReceiptStatus } from '../../enums/payment-receipt-status.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import {
  sanitizeReceiptDownloadFilename,
  WompiOrderReceiptService,
} from './wompi-order-receipt.service';

describe('WompiOrderReceiptService & OrdersController Receipt Endpoints (BE-WOMPI-34)', () => {
  const samplePdf = Buffer.from('%PDF-1.4\nOfficialReceipt\n%%EOF', 'utf8');
  const guestRawToken = 'guest-receipt-token-xyz-123';
  const guestTokenHash = crypto
    .createHash('sha256')
    .update(guestRawToken)
    .digest('hex');
  const privateStorageKey = 'private/wompi-receipts/test/wompi/tx-rec-1.pdf';

  const makeDeps = (overrides?: {
    order?: any;
    payment?: any;
    receipt?: any;
  }) => {
    const order =
      overrides && 'order' in overrides
        ? overrides.order
        : {
            id: 'ord-1',
            orderNumber: 'ORD2026001',
            customerId: 'cust-1',
            guestOrderAccessTokenHash: null,
          };
    const payment =
      overrides && 'payment' in overrides
        ? overrides.payment
        : {
            id: 'pay-1',
            orderId: 'ord-1',
            status: PaymentStatus.APPROVED,
            amount: '44.00',
            transactionId: 'tx-rec-1',
          };
    const receipt =
      overrides && 'receipt' in overrides
        ? overrides.receipt
        : {
            id: 'rec-1',
            orderId: 'ord-1',
            paymentId: 'pay-1',
            transactionId: 'tx-rec-1',
            status: PaymentReceiptStatus.READY,
            amount: '44.00',
            authorizationCode: 'AUTH-1',
            issuedAt: new Date('2026-12-16T23:00:00.000Z'),
            mimeType: 'application/pdf',
            fileSize: samplePdf.byteLength,
            storageKey: privateStorageKey,
          };

    const dataSource: any = {
      manager: {
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return order;
          if (cls === Payment) return payment;
          if (cls === PaymentReceipt) return receipt;
          return null;
        }),
      },
    };
    const storage: any = {
      getPrivateObject: jest.fn().mockResolvedValue({ Body: samplePdf }),
    };

    const service = new WompiOrderReceiptService(dataSource, storage);
    const controller = new OrdersController({} as any, service);
    return { service, controller, storage };
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('permite al propietario autenticado e invitado con token válido consultar y descargar sin exponer storageKey en metadatos', async () => {
    const { controller } = makeDeps();

    const meta = await controller.getOrderReceipt('ORD2026001', {
      user: { id: 'cust-1' },
    });
    expect(meta.status).toBe(PaymentReceiptStatus.READY);
    expect(meta.downloadAvailable).toBe(true);
    expect(JSON.stringify(meta)).not.toContain(privateStorageKey);

    const headers: Record<string, string> = {};
    const mockRes: any = {
      setHeader: jest.fn((k: string, v: string) => {
        headers[k] = v;
      }),
      status: jest.fn().mockReturnThis(),
      send: jest.fn(),
    };
    const logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    await controller.downloadOrderReceipt(
      'ORD2026001',
      { user: { id: 'cust-1' } },
      mockRes,
    );

    expect(headers['Content-Type']).toBe('application/pdf');
    expect(headers['Content-Disposition']).toBe(
      'attachment; filename="comprobante-ORD2026001.pdf"',
    );
    expect(headers['Cache-Control']).toBe(
      'no-store, no-cache, must-revalidate, private',
    );
    expect(mockRes.send).toHaveBeenCalledWith(samplePdf);

    // Auditoría sin storageKey, sin URL firmada y sin PII
    const auditLogs = logSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(auditLogs).toContain('[AUDIT_RECEIPT_DOWNLOAD_OK]');
    expect(auditLogs).not.toContain(privateStorageKey);
    expect(auditLogs).not.toContain('X-Amz-Signature');

    // Invitado válido
    const guestDeps = makeDeps({
      order: {
        id: 'ord-g',
        orderNumber: 'ORD-G1',
        customerId: null,
        guestOrderAccessTokenHash: guestTokenHash,
        guestOrderAccessTokenExpiresAt: new Date(Date.now() + 60_000),
      },
      payment: {
        id: 'pay-g',
        orderId: 'ord-g',
        status: PaymentStatus.APPROVED,
        amount: '44.00',
      },
      receipt: {
        id: 'rec-g',
        orderId: 'ord-g',
        paymentId: 'pay-g',
        transactionId: 'tx-g',
        status: PaymentReceiptStatus.READY,
        amount: '44.00',
        mimeType: 'application/pdf',
        fileSize: samplePdf.byteLength,
        storageKey: privateStorageKey,
      },
    });
    const guestMeta = await guestDeps.controller.getOrderReceipt(
      'ORD-G1',
      { user: null },
      guestRawToken,
    );
    expect(guestMeta.downloadAvailable).toBe(true);
  });

  it('rechaza acceso anti-IDOR (otro cliente, token ausente/inválido/vencido) y referencias inconsistentes', async () => {
    const { service } = makeDeps();
    await expect(
      service.getReceiptMetadata({
        orderIdentifier: 'ORD2026001',
        user: { id: 'intruder-999' },
      }),
    ).rejects.toThrow(ForbiddenException);

    const guestDeps = makeDeps({
      order: {
        id: 'ord-g',
        orderNumber: 'ORD-G1',
        customerId: null,
        guestOrderAccessTokenHash: guestTokenHash,
        guestOrderAccessTokenExpiresAt: new Date(Date.now() - 60_000),
      },
    });
    await expect(
      guestDeps.service.getReceiptMetadata({
        orderIdentifier: 'ORD-G1',
        guestAccessToken: guestRawToken,
      }),
    ).rejects.toThrow(UnauthorizedException);

    // Referencia inconsistente receipt.paymentId !== payment.id
    const inconsistentDeps = makeDeps({
      receipt: {
        id: 'rec-bad',
        orderId: 'ord-1',
        paymentId: 'pay-otra-orden',
        status: PaymentReceiptStatus.READY,
      },
    });
    await expect(
      inconsistentDeps.service.getReceiptMetadata({
        orderIdentifier: 'ORD2026001',
        user: { id: 'cust-1' },
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('en PENDING o FAILED oculta storageKey/mime/size y bloquea descarga con 409', async () => {
    const { service } = makeDeps({
      receipt: {
        id: 'rec-pend',
        orderId: 'ord-1',
        paymentId: 'pay-1',
        transactionId: 'tx-1',
        status: PaymentReceiptStatus.PENDING,
        amount: '44.00',
        storageKey: privateStorageKey,
      },
    });

    const meta = await service.getReceiptMetadata({
      orderIdentifier: 'ORD2026001',
      user: { id: 'cust-1' },
    });
    expect(meta.downloadAvailable).toBe(false);
    expect(meta.mimeType).toBeNull();
    expect(meta.fileSize).toBeNull();
    expect(JSON.stringify(meta)).not.toContain(privateStorageKey);

    await expect(
      service.downloadReceiptFile({
        orderIdentifier: 'ORD2026001',
        user: { id: 'cust-1' },
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('sanitiza nombres de archivo en Content-Disposition contra inyección CRLF y traversal', () => {
    const sanitized = sanitizeReceiptDownloadFilename(
      '../../evil"\r\nX-Injected: true\\hack.pdf',
    );
    expect(sanitized).not.toContain('\r');
    expect(sanitized).not.toContain('\n');
    expect(sanitized).not.toContain('"');
    expect(sanitized).not.toContain('..');
    expect(sanitized).not.toContain('/');
    expect(sanitized).not.toContain('\\');
  });
});
