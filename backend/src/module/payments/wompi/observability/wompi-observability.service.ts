import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, In } from 'typeorm';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { PaymentReceipt } from '../../entities/payment-receipt.entity';
import { PaymentWebhookEvent } from '../../entities/payment-webhook-event.entity';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentReceiptStatus } from '../../enums/payment-receipt-status.enum';
import { PaymentWebhookEventStatus } from '../../enums/payment-webhook-event-status.enum';
import { sanitizeWompiLogPayload } from '../http/wompi-log-sanitizer.util';

export interface WompiObservabilityContext {
  readonly correlationId?: string | null;
  readonly orderId?: string | null;
  readonly orderNumber?: string | null;
  readonly paymentId?: string | null;
  readonly paymentAttemptId?: string | null;
  readonly merchantReference?: string | null;
  readonly transactionId?: string | null;
  readonly receiptId?: string | null;
  readonly [key: string]: unknown;
}

export interface OperationalHealthReport {
  readonly evaluatedAt: string;
  readonly unknownAttemptsCount: number;
  readonly oldestUnknownAgeMs: number;
  readonly webhookQueueSize: number;
  readonly oldestWebhookAgeMs: number;
  readonly pendingReceiptsCount: number;
  readonly failedReceiptsCount: number;
  readonly oldestPendingReceiptAgeMs: number;
  readonly alerts: readonly string[];
}

const DEFAULT_UNKNOWN_AGE_THRESHOLD_MS = 5 * 60 * 1000;
const DEFAULT_WEBHOOK_QUEUE_THRESHOLD = 50;
const DEFAULT_RECEIPT_AGE_THRESHOLD_MS = 10 * 60 * 1000;

/**
 * Servicio central de observabilidad, trazabilidad por `correlationId`, métricas sin PII
 * y alertas operativas de Wompi (`BE-WOMPI-36`).
 */
@Injectable()
export class WompiObservabilityService {
  private readonly logger = new Logger(WompiObservabilityService.name);

  private oauthCalls = 0;
  private oauthErrors = 0;
  private oauthTotalDurationMs = 0;

  private httpCalls = 0;
  private httpErrors = 0;
  private httpTotalDurationMs = 0;

  private discrepancyAlerts = 0;
  private latePaymentIncidents = 0;
  private readonly recentAlerts: string[] = [];

  constructor(
    @Optional()
    private readonly dataSource?: DataSource,
    @Optional()
    private readonly configService?: ConfigService,
  ) {}

  public logStructured(
    level: 'log' | 'warn' | 'error',
    event: string,
    context: WompiObservabilityContext,
    extraSecrets: readonly (string | null | undefined)[] = [],
  ): void {
    const sanitized = sanitizeWompiLogPayload(
      {
        event,
        timestamp: new Date().toISOString(),
        ...context,
      },
      extraSecrets,
    );
    const serialized = JSON.stringify(sanitized);
    if (level === 'error') {
      this.logger.error(serialized);
    } else if (level === 'warn') {
      this.logger.warn(serialized);
    } else {
      this.logger.log(serialized);
    }
  }

  public recordOAuthCall(
    durationMs: number,
    success: boolean,
    errorCode?: string,
  ): void {
    this.oauthCalls += 1;
    this.oauthTotalDurationMs += Math.max(0, durationMs);
    if (!success) {
      this.oauthErrors += 1;
      this.logStructured('warn', 'wompi_oauth_error', {
        errorCode: errorCode ?? 'UNKNOWN',
        durationMs,
      });
    }
  }

  public recordHttpCall(
    operation: string,
    durationMs: number,
    success: boolean,
    errorCode?: string,
  ): void {
    this.httpCalls += 1;
    this.httpTotalDurationMs += Math.max(0, durationMs);
    if (!success) {
      this.httpErrors += 1;
      this.logStructured('warn', 'wompi_http_error', {
        operation,
        errorCode: errorCode ?? 'UNKNOWN',
        durationMs,
      });
    }
  }

  public recordDiscrepancyAlert(
    type: 'AMOUNT' | 'ENVIRONMENT' | 'REFERENCE' | 'APP_ID',
    context: WompiObservabilityContext,
  ): void {
    this.discrepancyAlerts += 1;
    const alertCode = `[ALERT_DISCREPANCY_${type}]`;
    this.pushAlert(alertCode);
    this.logStructured('error', 'wompi_discrepancy_alert', {
      alertCode,
      ...context,
    });
  }

  public recordLatePaymentIncident(context: WompiObservabilityContext): void {
    this.latePaymentIncidents += 1;
    const alertCode = '[ALERT_LATE_PAYMENT_INCIDENT]';
    this.pushAlert(alertCode);
    this.logStructured('error', 'wompi_late_payment_incident', {
      alertCode,
      ...context,
    });
  }

  public async evaluateOperationalHealth(options?: {
    now?: Date;
    unknownAgeThresholdMs?: number;
    webhookQueueThreshold?: number;
    receiptAgeThresholdMs?: number;
  }): Promise<OperationalHealthReport> {
    const now = options?.now ?? new Date();
    const unknownThreshold =
      options?.unknownAgeThresholdMs ??
      this.readNumericConfig(
        'WOMPI_ALERT_UNKNOWN_AGE_MS',
        DEFAULT_UNKNOWN_AGE_THRESHOLD_MS,
      );
    const webhookThreshold =
      options?.webhookQueueThreshold ??
      this.readNumericConfig(
        'WOMPI_ALERT_WEBHOOK_QUEUE_SIZE',
        DEFAULT_WEBHOOK_QUEUE_THRESHOLD,
      );
    const receiptThreshold =
      options?.receiptAgeThresholdMs ??
      this.readNumericConfig(
        'WOMPI_ALERT_RECEIPT_AGE_MS',
        DEFAULT_RECEIPT_AGE_THRESHOLD_MS,
      );

    const unknownAttempts = this.dataSource
      ? await this.dataSource.manager.find(PaymentAttempt, {
          where: { status: PaymentAttemptStatus.UNKNOWN },
        })
      : [];
    const pendingWebhooks = this.dataSource
      ? await this.dataSource.manager.find(PaymentWebhookEvent, {
          where: {
            status: In([
              PaymentWebhookEventStatus.RECEIVED,
              PaymentWebhookEventStatus.RETRYABLE,
            ]),
          },
        })
      : [];
    const pendingOrFailedReceipts = this.dataSource
      ? await this.dataSource.manager.find(PaymentReceipt, {
          where: {
            status: In([
              PaymentReceiptStatus.PENDING,
              PaymentReceiptStatus.FAILED,
            ]),
          },
        })
      : [];

    const oldestUnknownAgeMs = this.computeMaxAgeMs(
      unknownAttempts.map((a) => a.createdAt),
      now,
    );
    const oldestWebhookAgeMs = this.computeMaxAgeMs(
      pendingWebhooks.map((w) => w.receivedAt),
      now,
    );
    const pendingReceipts = pendingOrFailedReceipts.filter(
      (r) => r.status === PaymentReceiptStatus.PENDING,
    );
    const failedReceipts = pendingOrFailedReceipts.filter(
      (r) => r.status === PaymentReceiptStatus.FAILED,
    );
    const oldestPendingReceiptAgeMs = this.computeMaxAgeMs(
      pendingReceipts.map((r) => r.createdAt),
      now,
    );

    const alerts: string[] = [];

    if (unknownAttempts.length > 0 && oldestUnknownAgeMs >= unknownThreshold) {
      const code = '[ALERT_PROLONGED_UNKNOWN_ATTEMPTS]';
      alerts.push(code);
      this.pushAlert(code);
      this.logStructured('warn', 'wompi_alert_unknown_attempts', {
        alertCode: code,
        count: unknownAttempts.length,
        oldestAgeMs: oldestUnknownAgeMs,
      });
    }

    if (pendingWebhooks.length >= webhookThreshold) {
      const code = '[ALERT_WEBHOOK_BACKLOG]';
      alerts.push(code);
      this.pushAlert(code);
      this.logStructured('warn', 'wompi_alert_webhook_backlog', {
        alertCode: code,
        queueSize: pendingWebhooks.length,
        oldestAgeMs: oldestWebhookAgeMs,
      });
    }

    if (
      failedReceipts.length > 0 ||
      (pendingReceipts.length > 0 &&
        oldestPendingReceiptAgeMs >= receiptThreshold)
    ) {
      const code = '[ALERT_RECEIPT_RECOVERY_NEEDED]';
      alerts.push(code);
      this.pushAlert(code);
      this.logStructured('warn', 'wompi_alert_receipts', {
        alertCode: code,
        pendingCount: pendingReceipts.length,
        failedCount: failedReceipts.length,
        oldestPendingAgeMs: oldestPendingReceiptAgeMs,
      });
    }

    return {
      evaluatedAt: now.toISOString(),
      unknownAttemptsCount: unknownAttempts.length,
      oldestUnknownAgeMs,
      webhookQueueSize: pendingWebhooks.length,
      oldestWebhookAgeMs,
      pendingReceiptsCount: pendingReceipts.length,
      failedReceiptsCount: failedReceipts.length,
      oldestPendingReceiptAgeMs,
      alerts,
    };
  }

  public getMetricsSnapshot() {
    return {
      oauth: {
        calls: this.oauthCalls,
        errors: this.oauthErrors,
        avgDurationMs:
          this.oauthCalls > 0
            ? Math.round(this.oauthTotalDurationMs / this.oauthCalls)
            : 0,
      },
      http: {
        calls: this.httpCalls,
        errors: this.httpErrors,
        avgDurationMs:
          this.httpCalls > 0
            ? Math.round(this.httpTotalDurationMs / this.httpCalls)
            : 0,
      },
      discrepancyAlerts: this.discrepancyAlerts,
      latePaymentIncidents: this.latePaymentIncidents,
      recentAlerts: [...this.recentAlerts],
    };
  }

  private computeMaxAgeMs(dates: (Date | undefined)[], now: Date): number {
    let maxAge = 0;
    for (const d of dates) {
      if (d instanceof Date && !Number.isNaN(d.getTime())) {
        maxAge = Math.max(maxAge, Math.max(0, now.getTime() - d.getTime()));
      }
    }
    return maxAge;
  }

  private pushAlert(code: string): void {
    this.recentAlerts.push(code);
    if (this.recentAlerts.length > 100) {
      this.recentAlerts.shift();
    }
  }

  private readNumericConfig(key: string, fallback: number): number {
    const raw = this.configService?.get<unknown>(key);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }
}
