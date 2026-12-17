import { InventoryEventsPublisherService } from '../services/inventory-events-publisher.service';
import { InventoryNotificationListener } from './inventory-notification.listener';
import { InventoryStockEvent } from '../events/inventory-stock.event';

describe('InventoryNotificationListener', () => {
  let publisher: InventoryEventsPublisherService;
  let listener: InventoryNotificationListener;
  let mockNotificationPublisher: { publish: jest.Mock };
  let mockUserRepo: { findOne: jest.Mock };

  beforeEach(() => {
    publisher = new InventoryEventsPublisherService();
    mockNotificationPublisher = {
      publish: jest.fn().mockResolvedValue({ id: 'notif-inv-1' }),
    };
    mockUserRepo = {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 'user-admin-1', isActive: true }),
    };

    listener = new InventoryNotificationListener(
      publisher,
      mockNotificationPublisher as any,
      mockUserRepo as any,
    );
    listener.onModuleInit();
  });

  afterEach(() => {
    listener.onModuleDestroy();
  });

  it('debe procesar evento INVENTORY_OUT_OF_STOCK y publicar notificación', async () => {
    const event = new InventoryStockEvent({
      inventoryId: 'inv-1',
      productId: 'prod-100',
      currentStock: 0,
      minStock: 5,
      eventType: 'INVENTORY_OUT_OF_STOCK',
    });

    const res = await listener.handleStockEvent(event);
    expect(res).toBe(true);
    expect(mockNotificationPublisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        module: 'INVENTORY',
        type: 'INVENTORY_OUT_OF_STOCK',
        referenceId: 'prod-100',
        referenceType: 'PRODUCT',
      }),
    );
  });
});
