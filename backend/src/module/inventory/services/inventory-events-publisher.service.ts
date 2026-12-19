import { Injectable, Logger } from '@nestjs/common';
import { Subject, Observable } from 'rxjs';
import { InventoryStockEvent } from '../events/inventory-stock.event';
import { InventoryAvailabilityUpdatedEvent } from '../events/inventory-availability-updated.event';

export interface InventoryOutboxRecord {
  id: string;
  eventType: string;
  aggregateId: string;
  version: number;
  occurredAt: Date;
  status: 'PENDING' | 'PUBLISHED' | 'FAILED';
  payload: any;
}

@Injectable()
export class InventoryEventsPublisherService {
  private readonly logger = new Logger(InventoryEventsPublisherService.name);
  private readonly stockEventSubject = new Subject<InventoryStockEvent>();
  private readonly availabilityEventSubject =
    new Subject<InventoryAvailabilityUpdatedEvent>();
  private readonly processedEventIds = new Set<string>();
  private readonly outboxBuffer: InventoryOutboxRecord[] = [];
  private currentVersion = 0;

  get onInventoryStockEvent$(): Observable<InventoryStockEvent> {
    return this.stockEventSubject.asObservable();
  }

  get onAvailabilityUpdatedEvent$(): Observable<InventoryAvailabilityUpdatedEvent> {
    return this.availabilityEventSubject.asObservable();
  }

  getLatestVersion(): number {
    return this.currentVersion;
  }

  getOutboxHistory(productId?: string): InventoryOutboxRecord[] {
    if (productId) {
      return this.outboxBuffer.filter((rec) => rec.aggregateId === productId);
    }
    return [...this.outboxBuffer];
  }

  publishInventoryStockEvent(event: InventoryStockEvent): boolean {
    if (!event || !event.eventId || !event.inventoryId) {
      this.logger.warn('Intento de publicar InventoryStockEvent inválido');
      return false;
    }

    if (this.processedEventIds.has(event.eventId)) {
      this.logger.debug(
        `Evento ${event.eventType} omitido por duplicidad eventId=${event.eventId}`,
      );
      return false;
    }

    this.processedEventIds.add(event.eventId);
    if (this.processedEventIds.size > 5000) {
      const firstItem = this.processedEventIds.values().next().value;
      if (firstItem) {
        this.processedEventIds.delete(firstItem);
      }
    }

    this.logger.log(
      `[${event.eventType}] Evento de inventario publicado. eventId=${event.eventId} inventoryId=${event.inventoryId} productId=${event.productId} stock=${event.currentStock}`,
    );

    this.stockEventSubject.next(event);
    return true;
  }

  publishAvailabilityUpdated(
    event: InventoryAvailabilityUpdatedEvent,
  ): boolean {
    if (!event || !event.eventId || !event.inventoryId) {
      this.logger.warn(
        'Intento de publicar InventoryAvailabilityUpdatedEvent inválido',
      );
      return false;
    }

    if (this.processedEventIds.has(event.eventId)) {
      this.logger.debug(
        `Evento ${event.reason} omitido por duplicidad eventId=${event.eventId}`,
      );
      return false;
    }

    this.processedEventIds.add(event.eventId);
    if (this.processedEventIds.size > 5000) {
      const firstItem = this.processedEventIds.values().next().value;
      if (firstItem) {
        this.processedEventIds.delete(firstItem);
      }
    }

    // BE-FIX-FAV-09: Asignar secuencia de versión monótona creciente para evitar eventos atrasados
    const version = event.version ?? ++this.currentVersion;
    (event as any).version = version;

    // Conectar outbox de inventario
    const outboxRecord: InventoryOutboxRecord = {
      id: event.eventId,
      eventType: event.reason,
      aggregateId: event.productId ?? event.inventoryId,
      version,
      occurredAt: event.occurredAt ?? new Date(),
      status: 'PUBLISHED',
      payload: event,
    };
    this.outboxBuffer.push(outboxRecord);
    if (this.outboxBuffer.length > 5000) {
      this.outboxBuffer.shift();
    }

    this.logger.log(
      `[${event.reason}] Evento de disponibilidad publicado (v${version}). eventId=${event.eventId} inventoryId=${event.inventoryId} productId=${event.productId} reservedStock=${event.reservedStock}`,
    );

    this.availabilityEventSubject.next(event);
    return true;
  }
}
