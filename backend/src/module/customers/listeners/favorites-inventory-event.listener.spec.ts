import { FavoritesInventoryEventListener } from './favorites-inventory-event.listener';
import { FavoritesAvailabilityCacheService } from '../services/favorites-availability-cache.service';
import { InventoryEventsPublisherService } from '../../inventory/services/inventory-events-publisher.service';
import { InventoryAvailabilityUpdatedEvent } from '../../inventory/events/inventory-availability-updated.event';
import { InventoryStockEvent } from '../../inventory/events/inventory-stock.event';

describe('FavoritesInventoryEventListener', () => {
  let listener: FavoritesInventoryEventListener;
  let cacheService: FavoritesAvailabilityCacheService;
  let publisher: InventoryEventsPublisherService;

  beforeEach(() => {
    cacheService = new FavoritesAvailabilityCacheService();
    publisher = new InventoryEventsPublisherService();
    listener = new FavoritesInventoryEventListener(cacheService, publisher);
    listener.onModuleInit();
  });

  afterEach(() => {
    listener.onModuleDestroy();
  });

  it('debe estar definido e inicializarse correctamente', () => {
    expect(listener).toBeDefined();
  });

  it('debe invalidar cache de favoritos cuando se publica un evento RESERVATION_RELEASED', () => {
    const invalidateSpy = jest.spyOn(cacheService, 'invalidate');

    const event = new InventoryAvailabilityUpdatedEvent({
      inventoryId: 'inv-uuid-1',
      productId: 'prod-uuid-1',
      productVariantId: 'var-uuid-1',
      quantity: 2,
      reservedStock: 0,
      reason: 'RESERVATION_RELEASED',
    });

    publisher.publishAvailabilityUpdated(event);

    expect(invalidateSpy).toHaveBeenCalledWith(
      'prod-uuid-1',
      null,
      event.occurredAt.getTime(),
      expect.any(Number),
    );
  });

  it('debe invalidar cache de favoritos cuando se publica un evento RESERVATION_CREATED', () => {
    const invalidateSpy = jest.spyOn(cacheService, 'invalidate');

    const event = new InventoryAvailabilityUpdatedEvent({
      inventoryId: 'inv-uuid-1',
      productId: 'prod-uuid-1',
      productVariantId: 'var-uuid-1',
      quantity: 1,
      reservedStock: 1,
      reason: 'RESERVATION_CREATED',
    });

    publisher.publishAvailabilityUpdated(event);

    expect(invalidateSpy).toHaveBeenCalledWith(
      'prod-uuid-1',
      null,
      event.occurredAt.getTime(),
      expect.any(Number),
    );
  });

  it('debe invalidar cache de favoritos cuando se publica un evento RESERVATION_CONSUMED', () => {
    const invalidateSpy = jest.spyOn(cacheService, 'invalidate');

    const event = new InventoryAvailabilityUpdatedEvent({
      inventoryId: 'inv-uuid-1',
      productId: 'prod-uuid-1',
      productVariantId: 'var-uuid-1',
      quantity: 1,
      reservedStock: 0,
      reason: 'RESERVATION_CONSUMED',
    });

    publisher.publishAvailabilityUpdated(event);

    expect(invalidateSpy).toHaveBeenCalledWith(
      'prod-uuid-1',
      null,
      event.occurredAt.getTime(),
      expect.any(Number),
    );
  });

  it('debe invalidar cache de favoritos ante STOCK_ADJUSTED', () => {
    const invalidateSpy = jest.spyOn(cacheService, 'invalidate');

    const event = new InventoryAvailabilityUpdatedEvent({
      inventoryId: 'inv-uuid-1',
      productId: 'prod-uuid-1',
      quantity: 10,
      reservedStock: 0,
      reason: 'STOCK_ADJUSTED',
    });

    publisher.publishAvailabilityUpdated(event);

    expect(invalidateSpy).toHaveBeenCalledWith(
      'prod-uuid-1',
      null,
      event.occurredAt.getTime(),
      expect.any(Number),
    );
  });

  it('debe invalidar cache de favoritos ante evento de stock INVENTORY_OUT_OF_STOCK', () => {
    const invalidateSpy = jest.spyOn(cacheService, 'invalidate');

    const event = new InventoryStockEvent({
      inventoryId: 'inv-uuid-1',
      productId: 'prod-uuid-1',
      currentStock: 0,
      minStock: 5,
      eventType: 'INVENTORY_OUT_OF_STOCK',
    });

    publisher.publishInventoryStockEvent(event);

    expect(invalidateSpy).toHaveBeenCalledWith(
      'prod-uuid-1',
      null,
      event.changedAt.getTime(),
    );
  });

  it('debe operar con seguridad si el publisher no está inyectado (tolerancia a fallos)', () => {
    const safeListener = new FavoritesInventoryEventListener(
      cacheService,
      undefined,
    );
    expect(() => safeListener.onModuleInit()).not.toThrow();
    expect(() => safeListener.onModuleDestroy()).not.toThrow();
  });
});
