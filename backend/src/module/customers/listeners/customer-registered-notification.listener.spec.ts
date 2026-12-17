import { CustomerEventsPublisherService } from '../services/customer-events-publisher.service';
import { CustomerRegisteredNotificationListener } from './customer-registered-notification.listener';
import { CustomerRegisteredEvent } from '../events/customer-registered.event';

describe('CustomerRegisteredNotificationListener', () => {
  let publisher: CustomerEventsPublisherService;
  let listener: CustomerRegisteredNotificationListener;
  let mockNotificationPublisher: { publish: jest.Mock };
  let mockUserRepo: { findOne: jest.Mock };

  beforeEach(() => {
    publisher = new CustomerEventsPublisherService();
    mockNotificationPublisher = {
      publish: jest.fn().mockResolvedValue({ id: 'notif-1' }),
    };
    mockUserRepo = {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 'cust-123', email: 'juan@example.com' }),
    };

    listener = new CustomerRegisteredNotificationListener(
      publisher,
      mockNotificationPublisher as any,
      mockUserRepo as any,
    );
    listener.onModuleInit();
  });

  afterEach(() => {
    listener.onModuleDestroy();
  });

  it('debe procesar el evento CUSTOMER_REGISTERED y publicar la notificación', async () => {
    const event = new CustomerRegisteredEvent({
      customerId: 'cust-123',
      fullName: 'Juan Perez',
      email: 'juan@example.com',
    });

    const result = await listener.handleCustomerRegistered(event);
    expect(result).toBe(true);
    expect(mockNotificationPublisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        module: 'CUSTOMERS',
        type: 'CUSTOMER_REGISTERED',
        referenceId: 'cust-123',
        referenceType: 'CUSTOMER',
      }),
    );
  });
});
