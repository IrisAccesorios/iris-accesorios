import {
  EventSubscriber,
  EntitySubscriberInterface,
  UpdateEvent,
  RemoveEvent,
} from 'typeorm';
import { MethodNotAllowedException } from '@nestjs/common';
import { OrderStatusHistory } from '../entities/order-status-history.entity';

@EventSubscriber()
export class OrderStatusHistorySubscriber
  implements EntitySubscriberInterface<OrderStatusHistory>
{
  listenTo() {
    return OrderStatusHistory;
  }

  beforeUpdate(_event: UpdateEvent<OrderStatusHistory>) {
    throw new MethodNotAllowedException(
      'El historial de auditoria de ordenes es estrictamente inmutable (append-only); las operaciones de actualizacion estan prohibidas.',
    );
  }

  beforeRemove(_event: RemoveEvent<OrderStatusHistory>) {
    throw new MethodNotAllowedException(
      'El historial de auditoria de ordenes es estrictamente inmutable (append-only); el borrado fisico esta prohibido.',
    );
  }
}

