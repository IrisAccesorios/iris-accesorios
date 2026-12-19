import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual, IsNull, EntityManager } from 'typeorm';
import { OrderOutbox } from '../entities/order-outbox.entity';
import { OrderOutboxStatus } from '../enums/order-outbox-status.enum';
import { OrderEventsPublisherService } from './order-events-publisher.service';
import { OrderStatusChangedEvent } from '../events/order-status-changed.event';
import { ORDER_STATUS_CHANGED } from '../constants/order-events.constants';

export interface EnqueueOutboxParams {
  aggregateId: string;
  eventType: string;
  payload: Record<string, any>;
  correlationId?: string | null;
  payloadVersion?: number;
  maxRetries?: number;
  aggregateType?: string;
}

export type OutboxDispatchHandler = (
  event: OrderOutbox,
) => Promise<boolean | void>;

@Injectable()
export class OrderOutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderOutboxService.name);
  private workerInterval?: NodeJS.Timeout;
  private isProcessingBatch = false;
  private readonly customHandlers = new Map<string, OutboxDispatchHandler>();

  constructor(
    @InjectRepository(OrderOutbox)
    private readonly outboxRepository: Repository<OrderOutbox>,
    @Optional()
    private readonly eventsPublisher?: OrderEventsPublisherService,
  ) {}

  onModuleInit() {
    // Iniciar poller en background solo fuera del entorno de pruebas unitarias
    if (process.env.NODE_ENV !== 'test') {
      this.startPoller(10000); // Cada 10 segundos
    }
  }

  onModuleDestroy() {
    this.stopPoller();
  }

  /**
   * Inicia el trabajador en segundo plano para procesar eventos pendientes.
   */
  public startPoller(intervalMs: number): void {
    if (this.workerInterval) return;
    this.workerInterval = setInterval(() => {
      this.processPendingEvents().catch((err) => {
        this.logger.error('Error procesando lote de eventos outbox', err);
      });
    }, intervalMs);
    this.workerInterval.unref?.();
  }

  /**
   * Detiene el trabajador en segundo plano.
   */
  public stopPoller(): void {
    if (this.workerInterval) {
      clearInterval(this.workerInterval);
      this.workerInterval = undefined;
    }
  }

  /**
   * Registra un manejador externo personalizado por tipo de evento.
   */
  public registerHandler(
    eventType: string,
    handler: OutboxDispatchHandler,
  ): void {
    this.customHandlers.set(eventType, handler);
  }

  /**
   * Encola atómicamente un evento en el outbox transaccional dentro del EntityManager provisto.
   */
  async enqueue(
    tx: EntityManager,
    params: EnqueueOutboxParams,
  ): Promise<OrderOutbox> {
    const outboxRecord = tx.create(OrderOutbox, {
      aggregateType: params.aggregateType || 'ORDER',
      aggregateId: params.aggregateId,
      eventType: params.eventType,
      payloadVersion: params.payloadVersion ?? 1,
      payload: params.payload,
      correlationId: params.correlationId ?? null,
      status: OrderOutboxStatus.PENDING,
      retryCount: 0,
      maxRetries: params.maxRetries ?? 5,
      nextRetryAt: null,
      publishedAt: null,
      errorMessage: null,
    });

    const saved = await tx.save(OrderOutbox, outboxRecord);
    this.logger.debug(
      `Evento outbox encolado atómicamente. id=${saved.id} eventType=${saved.eventType} aggregateId=${saved.aggregateId} correlationId=${saved.correlationId}`,
    );
    return saved;
  }

  /**
   * Procesa y publica un evento individual con manejo de reintentos y backoff exponencial.
   */
  async publishEvent(
    outboxEvent: OrderOutbox,
    tx?: EntityManager,
  ): Promise<boolean> {
    if (!outboxEvent) return false;

    // Idempotencia: si ya fue publicado, retornar éxito sin duplicar envíos
    if (outboxEvent.status === OrderOutboxStatus.PUBLISHED) {
      return true;
    }

    try {
      // 1. Invocar manejador personalizado si está registrado para el tipo de evento
      const customHandler = this.customHandlers.get(outboxEvent.eventType);
      if (customHandler) {
        await customHandler(outboxEvent);
      }

      // 2. Despachar al publicador de dominio en memoria
      if (
        outboxEvent.eventType === ORDER_STATUS_CHANGED &&
        this.eventsPublisher
      ) {
        const payload = outboxEvent.payload;
        const domainEvent = new OrderStatusChangedEvent({
          eventId: payload.eventId || outboxEvent.id,
          correlationId:
            outboxEvent.correlationId ||
            payload.correlationId ||
            outboxEvent.id,
          orderId: payload.orderId || outboxEvent.aggregateId,
          orderNumber: payload.orderNumber,
          customerId: payload.customerId ?? null,
          previousStatus: payload.previousStatus,
          newStatus: payload.newStatus,
          changedById: payload.changedById ?? null,
          changedAt: payload.changedAt
            ? new Date(payload.changedAt)
            : new Date(),
        });

        this.eventsPublisher.publishOrderStatusChanged(domainEvent);
      }

      // 3. Marcar como exitosamente publicado
      outboxEvent.status = OrderOutboxStatus.PUBLISHED;
      outboxEvent.publishedAt = new Date();
      outboxEvent.errorMessage = null;

      if (tx) await tx.save(OrderOutbox, outboxEvent);
      else await this.outboxRepository.save(outboxEvent);
      this.logger.log(
        `Evento outbox publicado exitosamente. id=${outboxEvent.id} eventType=${outboxEvent.eventType} aggregateId=${outboxEvent.aggregateId}`,
      );
      return true;
    } catch (error: any) {
      const errMessage = error?.message || String(error);
      outboxEvent.retryCount = (outboxEvent.retryCount || 0) + 1;

      if (outboxEvent.retryCount >= outboxEvent.maxRetries) {
        // Agotó los reintentos: marcar como fallido persistente (Dead Letter)
        outboxEvent.status = OrderOutboxStatus.FAILED;
        outboxEvent.errorMessage = `Agotó ${outboxEvent.maxRetries} reintentos máximos: ${errMessage}`;
        this.logger.error(
          `Evento outbox falló persistentemente (DEAD_LETTER). id=${outboxEvent.id} aggregateId=${outboxEvent.aggregateId} error=${errMessage}`,
        );
      } else {
        // Backoff exponencial: 1000ms * 2^(retryCount) hasta un máximo de 5 minutos
        const backoffMs = Math.min(
          1000 * Math.pow(2, outboxEvent.retryCount),
          300000,
        );
        outboxEvent.status = OrderOutboxStatus.PENDING;
        outboxEvent.nextRetryAt = new Date(Date.now() + backoffMs);
        outboxEvent.errorMessage = `Reintento ${outboxEvent.retryCount}/${outboxEvent.maxRetries} programado: ${errMessage}`;
        this.logger.warn(
          `Fallo transitorio al publicar evento outbox. Reintentando en ${backoffMs}ms. id=${outboxEvent.id} error=${errMessage}`,
        );
      }

      if (tx) await tx.save(OrderOutbox, outboxEvent);
      else await this.outboxRepository.save(outboxEvent);
      return false;
    }
  }

  /**
   * Procesa el lote de eventos pendientes cuyo plazo de reintento esté vencido.
   */
  async processPendingEvents(
    limit = 50,
  ): Promise<{ processed: number; succeeded: number; failed: number }> {
    if (this.isProcessingBatch) {
      return { processed: 0, succeeded: 0, failed: 0 };
    }
    this.isProcessingBatch = true;
    try {
      // Cada worker reclama la siguiente fila bajo FOR UPDATE SKIP LOCKED.
      // El lock persiste hasta guardar el resultado y confirmar la transacción;
      // dos procesos/replicas nunca despachan simultáneamente el mismo outbox.
      if (this.outboxRepository.manager?.transaction) {
        let processed = 0;
        let succeeded = 0;
        let failed = 0;
        for (let i = 0; i < Math.min(100, Math.max(0, limit)); i++) {
          const outcome = await this.outboxRepository.manager.transaction(
            async (tx) => {
              const record = await tx
                .createQueryBuilder(OrderOutbox, 'outbox')
                .where('outbox.status = :status', {
                  status: OrderOutboxStatus.PENDING,
                })
                .andWhere(
                  '(outbox.nextRetryAt IS NULL OR outbox.nextRetryAt <= :now)',
                  { now: new Date() },
                )
                .orderBy('outbox.createdAt', 'ASC')
                .setLock('pessimistic_write')
                .setOnLocked('skip_locked')
                .getOne();
              if (!record) return null;
              return this.publishEvent(record, tx);
            },
          );
          if (outcome === null) break;
          processed++;
          if (outcome) succeeded++;
          else failed++;
        }
        return { processed, succeeded, failed };
      }

      const now = new Date();

      let pendingRecords: OrderOutbox[] = [];
      if (typeof this.outboxRepository.createQueryBuilder === 'function') {
        pendingRecords = await this.outboxRepository
          .createQueryBuilder('outbox')
          .where('outbox.status = :status', {
            status: OrderOutboxStatus.PENDING,
          })
          .andWhere(
            '(outbox.nextRetryAt IS NULL OR outbox.nextRetryAt <= :now)',
            { now },
          )
          .orderBy('outbox.createdAt', 'ASC')
          .take(limit)
          .getMany();
      } else if (typeof this.outboxRepository.find === 'function') {
        pendingRecords = await this.outboxRepository.find({
          where: [
            { status: OrderOutboxStatus.PENDING, nextRetryAt: IsNull() },
            {
              status: OrderOutboxStatus.PENDING,
              nextRetryAt: LessThanOrEqual(now),
            },
          ],
          order: { createdAt: 'ASC' },
          take: limit,
        });
      }

      let succeeded = 0;
      let failed = 0;

      for (const record of pendingRecords) {
        const ok = await this.publishEvent(record);
        if (ok) {
          succeeded++;
        } else {
          failed++;
        }
      }

      return {
        processed: pendingRecords.length,
        succeeded,
        failed,
      };
    } finally {
      this.isProcessingBatch = false;
    }
  }

  /**
   * Reenvío manual (replay) de un evento outbox fallido específico.
   */
  async replayFailedEvent(id: string): Promise<OrderOutbox> {
    const outbox = await this.outboxRepository.findOne({ where: { id } });
    if (!outbox) {
      throw new NotFoundException({
        code: 'OUTBOX_EVENT_NOT_FOUND',
        message: `No se encontró el evento outbox con identificador '${id}'`,
      });
    }

    outbox.status = OrderOutboxStatus.PENDING;
    outbox.retryCount = 0;
    outbox.nextRetryAt = new Date();
    outbox.errorMessage = null;

    await this.outboxRepository.save(outbox);
    await this.publishEvent(outbox);
    return outbox;
  }

  /**
   * Reenvío manual (replay) de todos los eventos outbox en estado FAILED.
   */
  async replayAllFailedEvents(): Promise<{
    replayedCount: number;
    succeeded: number;
    failed: number;
  }> {
    const failedEvents = await this.outboxRepository.find({
      where: { status: OrderOutboxStatus.FAILED },
    });

    let succeeded = 0;
    let failed = 0;

    for (const event of failedEvents) {
      event.status = OrderOutboxStatus.PENDING;
      event.retryCount = 0;
      event.nextRetryAt = new Date();
      event.errorMessage = null;
      await this.outboxRepository.save(event);

      const ok = await this.publishEvent(event);
      if (ok) {
        succeeded++;
      } else {
        failed++;
      }
    }

    return {
      replayedCount: failedEvents.length,
      succeeded,
      failed,
    };
  }

  /**
   * Consulta paginada de eventos fallidos para supervisión administrativa.
   */
  async getFailedEvents(
    page = 1,
    limit = 20,
  ): Promise<{
    items: OrderOutbox[];
    total: number;
    page: number;
    limit: number;
  }> {
    const [items, total] = await this.outboxRepository.findAndCount({
      where: { status: OrderOutboxStatus.FAILED },
      order: { updatedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      items,
      total,
      page,
      limit,
    };
  }
}
