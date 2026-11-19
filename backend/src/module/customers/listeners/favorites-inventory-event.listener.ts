import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
  Optional,
} from '@nestjs/common';
import { Subscription } from 'rxjs';
import { InventoryEventsPublisherService } from '../../inventory/services/inventory-events-publisher.service';
import { InventoryAvailabilityUpdatedEvent } from '../../inventory/events/inventory-availability-updated.event';
import { InventoryStockEvent } from '../../inventory/events/inventory-stock.event';
import { FavoritesAvailabilityCacheService } from '../services/favorites-availability-cache.service';

/**
 * BE-FIX-FAV-09: Listener desacoplado que conecta los eventos de inventario
 * (reservas creadas, liberadas, consumidas, expiradas o ajustes de stock)
 * con la invalidación inmediata de la disponibilidad de favoritos de clientes.
 */
@Injectable()
export class FavoritesInventoryEventListener
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(FavoritesInventoryEventListener.name);
  private availabilitySub?: Subscription;
  private stockSub?: Subscription;

  constructor(
    private readonly cacheService: FavoritesAvailabilityCacheService,
    @Optional()
    private readonly inventoryEventsPublisher?: InventoryEventsPublisherService,
  ) {}

  onModuleInit() {
    if (!this.inventoryEventsPublisher) {
      this.logger.warn(
        'InventoryEventsPublisherService no disponible. El listener de favoritos permanecerá inactivo.',
      );
      return;
    }

    // 1. Escuchar actualizaciones de disponibilidad por reservas o ajustes
    this.availabilitySub =
      this.inventoryEventsPublisher.onAvailabilityUpdatedEvent$.subscribe({
        next: (event: InventoryAvailabilityUpdatedEvent) => {
          this.handleAvailabilityUpdated(event);
        },
        error: (err) => {
          this.logger.error(
            'Error crítico en la suscripción de eventos de disponibilidad para favoritos',
            err,
          );
        },
      });

    // 2. Escuchar alertas de stock mínimo o agotado
    this.stockSub =
      this.inventoryEventsPublisher.onInventoryStockEvent$.subscribe({
        next: (event: InventoryStockEvent) => {
          this.handleStockEvent(event);
        },
        error: (err) => {
          this.logger.error(
            'Error crítico en la suscripción de eventos de stock de inventario para favoritos',
            err,
          );
        },
      });

    this.logger.log(
      'FavoritesInventoryEventListener inicializado y suscrito a eventos de inventario.',
    );
  }

  onModuleDestroy() {
    this.availabilitySub?.unsubscribe();
    this.stockSub?.unsubscribe();
  }

  /**
   * Procesa evento de disponibilidad e invalida la cache de favoritos correspondiente.
   */
  handleAvailabilityUpdated(event: InventoryAvailabilityUpdatedEvent): void {
    if (!event || !event.productId) {
      this.logger.warn(
        'Intento de procesar InventoryAvailabilityUpdatedEvent sin productId',
      );
      return;
    }

    const eventTimestamp = event.occurredAt
      ? event.occurredAt.getTime()
      : Date.now();
    const version = event.version;

    const invalidated = this.cacheService.invalidate(
      event.productId,
      event.branchId,
      eventTimestamp,
      version,
    );

    if (invalidated) {
      this.logger.log(
        `[FavoritesListener] Disponibilidad de favoritos invalidada tras ${event.reason} para productId=${event.productId} (branch=${event.branchId ?? 'global'}, v${version ?? 'none'})`,
      );
    }
  }

  /**
   * Procesa evento de stock e invalida la cache de favoritos.
   */
  handleStockEvent(event: InventoryStockEvent): void {
    if (!event || !event.productId) return;

    const eventTimestamp = event.changedAt
      ? event.changedAt.getTime()
      : Date.now();

    this.cacheService.invalidate(
      event.productId,
      null,
      eventTimestamp,
    );

    this.logger.log(
      `[FavoritesListener] Disponibilidad de favoritos invalidada tras ${event.eventType} para productId=${event.productId}`,
    );
  }
}

