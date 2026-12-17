import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { PaymentWebhookEvent } from '../../entities/payment-webhook-event.entity';
import {
  PaymentWebhookEventRepository,
  PaymentWebhookValidationError,
  WebhookCorrelationLinks,
} from '../../repositories/payment-webhook-event.repository';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { sanitizeWompiLogString } from '../http/wompi-log-sanitizer.util';

export const WOMPI_WEBHOOK_EVENT_HANDLER = 'WOMPI_WEBHOOK_EVENT_HANDLER';

export interface WompiWebhookEventHandler {
  handleEvent(
    event: PaymentWebhookEvent,
  ): Promise<WebhookCorrelationLinks | void>;
}

export interface ProcessWebhookBatchResult {
  readonly workerId: string;
  readonly claimedCount: number;
  readonly processedCount: number;
  readonly retryableCount: number;
  readonly exhaustedCount: number;
  readonly definitiveFailedCount: number;
}

const DEFAULT_BATCH_SIZE = 20;
const DEFAULT_LEASE_MS = 30_000;
const DEFAULT_MAX_RETRIES = 5;
const DEFAULT_BASE_BACKOFF_MS = 10_000;
const DEFAULT_MAX_BACKOFF_MS = 300_000;
const DEFAULT_POLL_INTERVAL_MS = 15_000;

/**
 * Worker durable de eventos webhook Wompi (`BE-WOMPI-23`):
 * - Reclama lotes con `FOR UPDATE SKIP LOCKED` y lease temporal (`PROCESSING`) para
 *   evitar doble procesamiento entre réplicas concurrentes y permitir recuperación tras reinicio.
 * - Clasifica fallos recuperables (429/5xx/timeout/red/DB) vs definitivos.
 * - Aplica backoff exponencial (`RETRYABLE`) hasta `maxRetries`; al agotar reintentos
 *   escala alerta operativa conservando evidencia sanitizada sin aprobar pagos por error.
 */
@Injectable()
export class WompiWebhookProcessorService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(WompiWebhookProcessorService.name);
  private readonly defaultWorkerId = `wompi-webhook-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
  private timer: NodeJS.Timeout | null = null;
  private isTickRunning = false;

  constructor(
    private readonly webhookEventRepository: PaymentWebhookEventRepository,
    @Optional()
    private readonly configService?: ConfigService,
    @Optional()
    @Inject(WOMPI_WEBHOOK_EVENT_HANDLER)
    private eventHandler?: WompiWebhookEventHandler,
  ) {}

  public setEventHandler(handler: WompiWebhookEventHandler): void {
    this.eventHandler = handler;
  }

  onApplicationBootstrap(): void {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.DISABLE_WEBHOOK_WORKER === 'true'
    ) {
      return;
    }

    const intervalMs =
      Number(this.configService?.get('WOMPI_WEBHOOK_POLL_INTERVAL_MS')) ||
      DEFAULT_POLL_INTERVAL_MS;

    this.timer = setInterval(() => {
      this.processDueEventsBatch().catch((err: any) => {
        this.logger.error(
          `[BE-WOMPI-23] Error en ciclo de worker webhook: ${sanitizeWompiLogString(err?.message || 'Error')}`,
        );
      });
    }, intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async processDueEventsBatch(options?: {
    workerId?: string;
    batchSize?: number;
    leaseDurationMs?: number;
    maxRetries?: number;
    baseBackoffMs?: number;
    maxBackoffMs?: number;
    now?: Date;
  }): Promise<ProcessWebhookBatchResult> {
    const workerId = options?.workerId?.trim() || this.defaultWorkerId;
    const batchSize = options?.batchSize ?? DEFAULT_BATCH_SIZE;
    const leaseDurationMs = options?.leaseDurationMs ?? DEFAULT_LEASE_MS;
    const maxRetries = options?.maxRetries ?? this.resolveMaxRetries();
    const baseBackoffMs = options?.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
    const maxBackoffMs = options?.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
    const now = options?.now ?? new Date();

    if (this.isTickRunning && !options?.workerId) {
      return {
        workerId,
        claimedCount: 0,
        processedCount: 0,
        retryableCount: 0,
        exhaustedCount: 0,
        definitiveFailedCount: 0,
      };
    }

    this.isTickRunning = true;
    try {
      const claimed = await this.webhookEventRepository.claimDueEventsBatch(
        workerId,
        batchSize,
        leaseDurationMs,
        now,
      );

      let processedCount = 0;
      let retryableCount = 0;
      let exhaustedCount = 0;
      let definitiveFailedCount = 0;

      for (const evt of claimed) {
        try {
          const links = this.eventHandler
            ? ((await this.eventHandler.handleEvent(evt)) ?? undefined)
            : undefined;

          await this.webhookEventRepository.markProcessed(
            evt.id,
            workerId,
            links,
            now,
          );
          processedCount++;
        } catch (error: any) {
          const safeError = sanitizeWompiLogString(
            error?.message || 'Error procesando webhook Wompi',
          );

          if (this.isDefinitiveError(error)) {
            this.logger.error(
              `[BE-WOMPI-23][DEFINITIVE_FAILURE] eventId=${evt.id} tx=${evt.transactionId ?? 'N/A'} motivo=${safeError}`,
            );
            await this.webhookEventRepository.markProcessed(
              evt.id,
              workerId,
              { correlationId: evt.correlationId ?? null },
              now,
            );
            definitiveFailedCount++;
            continue;
          }

          const nextAttemptNumber = (evt.attemptCount ?? 0) + 1;
          if (nextAttemptNumber >= maxRetries) {
            this.logger.error(
              `[BE-WOMPI-23][ALERT_EXHAUSTED] Evento webhook agotó ${maxRetries} reintentos; requiere conciliación manual. eventId=${evt.id} tx=${evt.transactionId ?? 'N/A'} ref=${evt.merchantReference ?? 'N/A'} error=${safeError}`,
            );
            await this.webhookEventRepository.markProcessed(
              evt.id,
              workerId,
              { correlationId: evt.correlationId ?? null },
              now,
            );
            exhaustedCount++;
            continue;
          }

          const delayMs = Math.min(
            maxBackoffMs,
            baseBackoffMs * Math.pow(2, nextAttemptNumber - 1),
          );
          const nextAttemptAt = new Date(now.getTime() + delayMs);

          await this.webhookEventRepository.markRetryable(
            evt.id,
            workerId,
            nextAttemptAt,
            safeError,
          );
          retryableCount++;
        }
      }

      return {
        workerId,
        claimedCount: claimed.length,
        processedCount,
        retryableCount,
        exhaustedCount,
        definitiveFailedCount,
      };
    } finally {
      this.isTickRunning = false;
    }
  }

  private resolveMaxRetries(): number {
    const raw = this.configService?.get<unknown>('WOMPI_WEBHOOK_MAX_RETRIES');
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 20) {
      return parsed;
    }
    return DEFAULT_MAX_RETRIES;
  }

  private isDefinitiveError(error: unknown): boolean {
    if (error instanceof PaymentWebhookValidationError) {
      return true;
    }
    if (error instanceof WompiApiError) {
      if (error.ambiguous || error.retryable) {
        return false;
      }
      if (
        error.code === WompiApiErrorCode.WOMPI_RATE_LIMITED ||
        error.code === WompiApiErrorCode.WOMPI_SERVER_ERROR ||
        error.code === WompiApiErrorCode.WOMPI_TIMEOUT ||
        error.code === WompiApiErrorCode.WOMPI_TRANSPORT_ERROR
      ) {
        return false;
      }
      return (
        error.code === WompiApiErrorCode.WOMPI_BAD_REQUEST ||
        error.code === WompiApiErrorCode.WOMPI_NOT_FOUND ||
        error.code === WompiApiErrorCode.WOMPI_FORBIDDEN
      );
    }
    return false;
  }
}
