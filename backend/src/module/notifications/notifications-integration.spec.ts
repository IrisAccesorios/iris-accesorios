import { Test, TestingModule } from '@nestjs/testing';
import { Injectable, Inject } from '@nestjs/common';
import {
  NOTIFICATION_PUBLISHER,
  NotificationPublisher,
} from './interfaces/notification-publisher.interface';
import { NotificationsService } from './services/notifications.service';
import { NotificationResponseDto } from './dto/notification-response.dto';
import { TECHNICAL_NOTIFICATION_EVENTS } from './constants/technical-events.constant';

@Injectable()
class ConsumerModuleOrdersService {
  constructor(
    @Inject(NOTIFICATION_PUBLISHER)
    private readonly notificationPublisher: NotificationPublisher,
  ) {}

  async dispatchOrder(
    orderId: string,
    userId: string,
  ): Promise<NotificationResponseDto> {
    return await this.notificationPublisher.publish({
      userId,
      module: 'ORDERS',
      type: TECHNICAL_NOTIFICATION_EVENTS.ORDER_READY_FOR_DISPATCH,
      title: 'Pedido listo para entrega',
      message: `El pedido ${orderId} ha sido despachado exitosamente.`,
      referenceId: orderId,
      referenceType: 'Order',
    });
  }
}

describe('Consumer Module Integration Test (DI NotificationPublisher)', () => {
  let ordersService: ConsumerModuleOrdersService;
  let mockNotificationsService: jest.Mocked<Partial<NotificationsService>>;

  const mockUserId = '550e8400-e29b-41d4-a716-446655440000';
  const mockOrderId = '550e8400-e29b-41d4-a716-446655441111';

  beforeEach(async () => {
    mockNotificationsService = {
      publish: jest.fn(async (dto: any) => ({
        id: 'notif-published-uuid-9999',
        type: dto.type,
        tab: 'NOTIFICATIONS' as any,
        title: dto.title,
        message: dto.message,
        priority: dto.priority || ('MEDIUM' as any),
        status: dto.status || ('NEW' as any),
        isRead: false,
        readAt: null,
        createdAt: new Date(),
        referenceId: dto.referenceId,
        referenceType: dto.referenceType,
        module: dto.module,
      })),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        ConsumerModuleOrdersService,
        {
          provide: NOTIFICATION_PUBLISHER,
          useValue: mockNotificationsService,
        },
      ],
    }).compile();

    ordersService = moduleRef.get<ConsumerModuleOrdersService>(
      ConsumerModuleOrdersService,
    );
  });

  it('Consumer module should inject NOTIFICATION_PUBLISHER and publish notification without direct DB dependency', async () => {
    const result = await ordersService.dispatchOrder(mockOrderId, mockUserId);

    expect(result).toBeDefined();
    expect(result.id).toBe('notif-published-uuid-9999');
    expect(result.type).toBe('ORDER_READY_FOR_DISPATCH');
    expect(result.module).toBe('ORDERS');
    expect(result.referenceId).toBe(mockOrderId);
    expect(mockNotificationsService.publish).toHaveBeenCalledTimes(1);
  });
});
