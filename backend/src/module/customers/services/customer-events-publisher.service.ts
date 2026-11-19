import { Injectable, Logger } from '@nestjs/common';
import { Subject, Observable } from 'rxjs';
import { CustomerRegisteredEvent } from '../events/customer-registered.event';

@Injectable()
export class CustomerEventsPublisherService {
  private readonly logger = new Logger(CustomerEventsPublisherService.name);
  private readonly customerRegisteredSubject =
    new Subject<CustomerRegisteredEvent>();
  private readonly processedEventIds = new Set<string>();

  get onCustomerRegistered$(): Observable<CustomerRegisteredEvent> {
    return this.customerRegisteredSubject.asObservable();
  }

  publishCustomerRegistered(event: CustomerRegisteredEvent): boolean {
    if (!event || !event.eventId || !event.customerId) {
      this.logger.warn('Intento de publicar CustomerRegisteredEvent inválido');
      return false;
    }

    if (this.processedEventIds.has(event.eventId)) {
      this.logger.debug(
        `Evento CUSTOMER_REGISTERED omitido por duplicidad eventId=${event.eventId}`,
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
      `[CUSTOMER_REGISTERED] Evento publicado. eventId=${event.eventId} customerId=${event.customerId}`,
    );

    this.customerRegisteredSubject.next(event);
    return true;
  }
}
