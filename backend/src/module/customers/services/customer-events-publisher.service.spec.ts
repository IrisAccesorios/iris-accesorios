import { CustomerEventsPublisherService } from './customer-events-publisher.service';
import { CustomerRegisteredEvent } from '../events/customer-registered.event';

describe('CustomerEventsPublisherService', () => {
  let service: CustomerEventsPublisherService;

  beforeEach(() => {
    service = new CustomerEventsPublisherService();
  });

  it('debe publicar eventos CUSTOMER_REGISTERED', (done) => {
    const event = new CustomerRegisteredEvent({
      customerId: 'cust-123',
      fullName: 'Juan Perez',
      email: 'juan@example.com',
    });

    service.onCustomerRegistered$.subscribe((receivedEvent) => {
      expect(receivedEvent.customerId).toBe('cust-123');
      expect(receivedEvent.fullName).toBe('Juan Perez');
      done();
    });

    const published = service.publishCustomerRegistered(event);
    expect(published).toBe(true);
  });

  it('debe evitar publicaciones duplicadas por eventId', () => {
    const event = new CustomerRegisteredEvent({
      eventId: 'evt-dup-1',
      customerId: 'cust-123',
      fullName: 'Juan Perez',
      email: 'juan@example.com',
    });

    expect(service.publishCustomerRegistered(event)).toBe(true);
    expect(service.publishCustomerRegistered(event)).toBe(false);
  });
});
