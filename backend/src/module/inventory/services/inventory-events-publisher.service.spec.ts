import { InventoryEventsPublisherService } from './inventory-events-publisher.service';
import { InventoryStockEvent } from '../events/inventory-stock.event';
import { InventoryAvailabilityUpdatedEvent } from '../events/inventory-availability-updated.event';

describe('InventoryEventsPublisherService', () => {
  let service: InventoryEventsPublisherService;

  beforeEach(() => {
    service = new InventoryEventsPublisherService();
  });

  it('debe publicar eventos de inventario (LOW_STOCK / OUT_OF_STOCK)', (done) => {
    const event = new InventoryStockEvent({
      inventoryId: 'inv-1',
      productId: 'prod-1',
      currentStock: 0,
      minStock: 5,
      eventType: 'INVENTORY_OUT_OF_STOCK',
    });

    service.onInventoryStockEvent$.subscribe((receivedEvent) => {
      expect(receivedEvent.productId).toBe('prod-1');
      expect(receivedEvent.eventType).toBe('INVENTORY_OUT_OF_STOCK');
      done();
    });

    const published = service.publishInventoryStockEvent(event);
    expect(published).toBe(true);
  });

  it('debe publicar eventos de disponibilidad, asignar versión monótona y registrar en outbox', (done) => {
    const event = new InventoryAvailabilityUpdatedEvent({
      inventoryId: 'inv-1',
      productId: 'prod-1',
      productVariantId: 'var-1',
      quantity: 1,
      reservedStock: 0,
      reason: 'RESERVATION_RELEASED',
    });

    service.onAvailabilityUpdatedEvent$.subscribe((received) => {
      expect(received.productId).toBe('prod-1');
      expect(received.reason).toBe('RESERVATION_RELEASED');
      expect(received.version).toBe(1);

      const outbox = service.getOutboxHistory('prod-1');
      expect(outbox.length).toBe(1);
      expect(outbox[0].aggregateId).toBe('prod-1');
      expect(outbox[0].version).toBe(1);
      expect(outbox[0].status).toBe('PUBLISHED');
      done();
    });

    const published = service.publishAvailabilityUpdated(event);
    expect(published).toBe(true);
    expect(service.getLatestVersion()).toBe(1);
  });

  it('debe descartar eventos duplicados con el mismo eventId', () => {
    const event = new InventoryAvailabilityUpdatedEvent({
      eventId: 'fixed-event-id-123',
      inventoryId: 'inv-1',
      productId: 'prod-1',
      quantity: 1,
      reservedStock: 0,
      reason: 'RESERVATION_RELEASED',
    });

    expect(service.publishAvailabilityUpdated(event)).toBe(true);
    expect(service.publishAvailabilityUpdated(event)).toBe(false);
  });

  it('debe rechazar eventos inválidos sin eventId o inventoryId', () => {
    const invalidEvent: any = {
      productId: 'prod-1',
      reason: 'RESERVATION_RELEASED',
    };
    expect(service.publishAvailabilityUpdated(invalidEvent)).toBe(false);
  });
});
