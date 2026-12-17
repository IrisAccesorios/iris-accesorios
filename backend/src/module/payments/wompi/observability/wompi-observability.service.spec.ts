import { Logger } from '@nestjs/common';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { PaymentReceipt } from '../../entities/payment-receipt.entity';
import { PaymentWebhookEvent } from '../../entities/payment-webhook-event.entity';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentReceiptStatus } from '../../enums/payment-receipt-status.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { PaymentWebhookEventStatus } from '../../enums/payment-webhook-event-status.enum';
import { WompiDomainException } from '../domain/wompi-domain-errors';
import { PaymentTransitionOrigin } from '../domain/wompi-domain.contracts';
import { WompiObservabilityService } from './wompi-observability.service';
import { WompiTransactionVerificationService } from '../services/wompi-transaction-verification.service';

describe('WompiObservabilityService & Recuperación Operativa (BE-WOMPI-36)', () => {
  const now = new Date('2026-12-16T23:40:00.000Z');

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('emite logs estructurados por correlationId sin exponer PII ni secretos en logs o métricas', () => {
    const logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    const obs = new WompiObservabilityService();
    obs.logStructured(
      'log',
      'wompi_checkout_trace',
      {
        correlationId: 'corr-e2e-123',
        orderId: 'ord-1',
        orderNumber: 'ORD2026001',
        merchantReference: 'IRIS-ORD2026001-ABCD',
        email: 'cliente@example.com',
        phone: '+50371234567',
        client_secret: 'secret-val-999',
      },
      ['secret-val-999'],
    );

    obs.recordOAuthCall(120, true);
    obs.recordHttpCall('POST /EnlacePago', 250, false, 'WOMPI_TIMEOUT');

    const logged = logSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(logged).toContain('corr-e2e-123');
    expect(logged).toContain('ORD2026001');
    expect(logged).not.toContain('cliente@example.com');
    expect(logged).not.toContain('71234567');
    expect(logged).not.toContain('secret-val-999');

    const metrics = obs.getMetricsSnapshot();
    expect(metrics.oauth.calls).toBe(1);
    expect(metrics.http.calls).toBe(1);
    expect(metrics.http.errors).toBe(1);
    expect(JSON.stringify(metrics)).not.toContain('cliente@example.com');
  });

  it('dispara alertas operativas ante backlog de webhooks, UNKNOWN prolongados y recibos FAILED sin revertir APPROVED', async () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    const oldDate = new Date(now.getTime() - 20 * 60 * 1000);
    const dataSource: any = {
      manager: {
        find: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === PaymentAttempt) {
            return [
              {
                id: 'att-unk-1',
                status: PaymentAttemptStatus.UNKNOWN,
                createdAt: oldDate,
              },
            ];
          }
          if (cls === PaymentWebhookEvent) {
            return Array.from({ length: 55 }, (_, i) => ({
              id: `wh-${i}`,
              status: PaymentWebhookEventStatus.RECEIVED,
              receivedAt: oldDate,
            }));
          }
          if (cls === PaymentReceipt) {
            return [
              {
                id: 'rec-fail-1',
                status: PaymentReceiptStatus.FAILED,
                createdAt: oldDate,
              },
            ];
          }
          return [];
        }),
      },
    };

    const obs = new WompiObservabilityService(dataSource);
    const health = await obs.evaluateOperationalHealth({ now });

    expect(health.unknownAttemptsCount).toBe(1);
    expect(health.webhookQueueSize).toBe(55);
    expect(health.failedReceiptsCount).toBe(1);
    expect(health.alerts).toEqual(
      expect.arrayContaining([
        '[ALERT_PROLONGED_UNKNOWN_ATTEMPTS]',
        '[ALERT_WEBHOOK_BACKLOG]',
        '[ALERT_RECEIPT_RECOVERY_NEEDED]',
      ]),
    );
    expect(warnSpy).toHaveBeenCalled();
  });

  it('genera alerta operativa ante discrepancia de monto o ambiente sin aprobar jamás el pago inconsistente', async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    const obs = new WompiObservabilityService();
    const verifier = new WompiTransactionVerificationService(
      {
        getTransaccionCompra: jest.fn().mockResolvedValue({
          idTransaccion: 'tx-mismatch',
          esReal: false,
          esAprobada: true,
          codigoAutorizacion: 'AUTH-1',
          monto: 10.0, // Discrepancia vs 44.00
          fechaTransaccion: now.toISOString(),
          resultadoTransaccion: 'ExitosaAprobada',
          idEnlace: 9001,
          identificadorEnlaceComercio: 'IRIS-ORD1-ABCD',
          idAplicativo: 'app-1',
        }),
      } as any,
      {
        getExpectedEstaProductivo: () => false,
        getExpectedAppId: () => 'app-1',
      } as any,
      { findByTransactionId: jest.fn().mockResolvedValue(null) } as any,
      obs,
    );

    const payment = {
      id: 'pay-1',
      amount: '44.00',
      currency: 'USD',
      status: PaymentStatus.PENDING,
    };
    await expect(
      verifier.verifyTransaction({
        transactionId: 'tx-mismatch',
        source: PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
        order: { id: 'ord-1', totalAmount: '44.00', totalCents: 4400 },
        payment,
        paymentAttempt: {
          id: 'att-1',
          externalLinkId: '9001',
          merchantReference: 'IRIS-ORD1-ABCD',
        },
      }),
    ).rejects.toThrow(WompiDomainException);

    expect(payment.status).toBe(PaymentStatus.PENDING);
    expect(obs.getMetricsSnapshot().discrepancyAlerts).toBe(1);
    expect(obs.getMetricsSnapshot().recentAlerts).toContain(
      '[ALERT_DISCREPANCY_AMOUNT]',
    );
    expect(errorSpy).toHaveBeenCalled();
  });
});
