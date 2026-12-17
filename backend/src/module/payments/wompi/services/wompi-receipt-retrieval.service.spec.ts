import * as crypto from 'crypto';
import { Payment } from '../../entities/payment.entity';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { WompiDomainException } from '../domain/wompi-domain-errors';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { HttpWompiProvider } from '../providers/http-wompi.provider';
import {
  validateWompiReceiptBinary,
  WompiReceiptRetrievalService,
} from './wompi-receipt-retrieval.service';

describe('WompiReceiptRetrievalService & HttpWompiProvider.getReceipt (BE-WOMPI-31)', () => {
  const samplePdf = Buffer.from(
    '%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF',
    'utf8',
  );
  const samplePng = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
  ]);
  const sampleHtml = Buffer.from(
    '<!DOCTYPE html><html><body>502 Bad Gateway</body></html>',
    'utf8',
  );

  const makeDeps = (paymentStatus: PaymentStatus = PaymentStatus.APPROVED) => {
    const payment: any = {
      id: 'pay-1',
      orderId: 'ord-1',
      status: paymentStatus,
      externalReference: 'AUTH-REC-1',
      updatedAt: new Date('2026-12-16T23:00:00.000Z'),
    };
    const attempt: any = {
      id: 'att-1',
      paymentId: 'pay-1',
      transactionId: 'tx-rec-1',
      authorizationCode: 'AUTH-REC-1',
      confirmedAt: new Date('2026-12-16T23:00:00.000Z'),
    };

    const wompiHttp: any = {
      getComprobanteTransaccion: jest.fn().mockResolvedValue({
        content: samplePdf,
        contentType: 'application/pdf',
        byteLength: samplePdf.byteLength,
      }),
    };
    const wompiConfig: any = {
      getTimings: jest.fn().mockReturnValue({ httpTimeoutMs: 5000 }),
      getIrisUrls: jest.fn().mockReturnValue({}),
      getCommercialPaymentForms: jest.fn().mockReturnValue({}),
    };
    const attemptRepo: any = {
      findByTransactionId: jest.fn().mockResolvedValue(attempt),
    };
    const dataSource: any = {
      manager: {
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Payment) return payment;
          return null;
        }),
      },
    };

    const service = new WompiReceiptRetrievalService(
      wompiHttp,
      wompiConfig,
      dataSource,
      attemptRepo,
    );
    const provider = new HttpWompiProvider(wompiHttp, wompiConfig);

    return { service, provider, wompiHttp, payment };
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rechaza recuperar comprobante si la transacción no está aprobada (PENDING/FAILED)', async () => {
    const { service, wompiHttp } = makeDeps(PaymentStatus.PENDING);

    await expect(service.fetchVerifiedReceipt('tx-rec-1')).rejects.toThrow(
      WompiDomainException,
    );
    expect(wompiHttp.getComprobanteTransaccion).not.toHaveBeenCalled();
  });

  it('preserva bytes exactos e integridad SHA-256 para PDF y PNG válidos, y rechaza HTML o magic bytes inválidos', async () => {
    const { service, provider } = makeDeps(PaymentStatus.APPROVED);

    const res = await service.fetchVerifiedReceipt('tx-rec-1');
    const expectedSha = crypto
      .createHash('sha256')
      .update(samplePdf)
      .digest('hex');

    expect(res.file.content.equals(samplePdf)).toBe(true);
    expect(res.file.contentType).toBe('application/pdf');
    expect(res.metadata.sha256).toBe(expectedSha);
    expect(res.metadata.authorizationCode).toBe('AUTH-REC-1');

    const providerFile = await provider.getReceipt('tx-rec-1');
    expect(providerFile.content.equals(samplePdf)).toBe(true);

    expect(validateWompiReceiptBinary(samplePng, 'image/png').mimeType).toBe(
      'image/png',
    );
    expect(() =>
      validateWompiReceiptBinary(sampleHtml, 'application/pdf'),
    ).toThrow(WompiApiError);
    expect(() =>
      validateWompiReceiptBinary(Buffer.alloc(0), 'application/pdf'),
    ).toThrow(WompiApiError);
    expect(() =>
      validateWompiReceiptBinary(Buffer.from('TRUNCATED'), 'application/pdf'),
    ).toThrow(WompiApiError);
  });

  it('descarga desde URL HTTPS permitida de Wompi y rechaza hosts no permitidos / esquemas inseguros (anti-SSRF)', async () => {
    const { service, wompiHttp } = makeDeps(PaymentStatus.APPROVED);

    // URL maliciosa hacia metadata/host no permitido -> rechazada
    const badJson = Buffer.from(
      JSON.stringify({
        urlComprobante: 'http://169.254.169.254/latest/meta-data',
      }),
      'utf8',
    );
    wompiHttp.getComprobanteTransaccion.mockResolvedValueOnce({
      content: badJson,
      contentType: 'application/json',
      byteLength: badJson.byteLength,
    });
    await expect(service.fetchVerifiedReceipt('tx-rec-1')).rejects.toThrow(
      WompiApiError,
    );

    // URL HTTPS oficial de Wompi -> descarga con redirect: 'error'
    const goodJson = Buffer.from(
      JSON.stringify({
        urlComprobante: 'https://api.wompi.sv/receipts/tx-rec-1.pdf',
      }),
      'utf8',
    );
    wompiHttp.getComprobanteTransaccion.mockResolvedValueOnce({
      content: goodJson,
      contentType: 'application/json',
      byteLength: goodJson.byteLength,
    });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => 'application/pdf' },
      arrayBuffer: async () =>
        samplePdf.buffer.slice(
          samplePdf.byteOffset,
          samplePdf.byteOffset + samplePdf.byteLength,
        ),
    } as any);

    const res = await service.fetchVerifiedReceipt('tx-rec-1');
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.wompi.sv/receipts/tx-rec-1.pdf',
      expect.objectContaining({ redirect: 'error' }),
    );
    expect(res.file.content.equals(samplePdf)).toBe(true);
  });

  it('clasifica 404 temporal, 429 y 5xx como recuperables sin revertir el estado APPROVED del pago', async () => {
    const { service, wompiHttp, payment } = makeDeps(PaymentStatus.APPROVED);

    for (const code of [
      WompiApiErrorCode.WOMPI_NOT_FOUND,
      WompiApiErrorCode.WOMPI_RATE_LIMITED,
      WompiApiErrorCode.WOMPI_SERVER_ERROR,
    ]) {
      wompiHttp.getComprobanteTransaccion.mockRejectedValueOnce(
        new WompiApiError(code, 'Error temporal', {
          httpStatus: code === WompiApiErrorCode.WOMPI_NOT_FOUND ? 404 : 503,
          retryable: true,
          ambiguous: false,
        }),
      );

      try {
        await service.fetchVerifiedReceipt('tx-rec-1');
        fail('Debe lanzar WompiApiError recuperable');
      } catch (err: any) {
        expect(err).toBeInstanceOf(WompiApiError);
        expect(err.retryable).toBe(true);
      }
      expect(payment.status).toBe(PaymentStatus.APPROVED);
    }
  });
});
