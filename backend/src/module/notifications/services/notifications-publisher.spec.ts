import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';

describe('NotificationsPublisher & Creation Unit Tests', () => {
  let service: NotificationsService;
  let notificationsRepository: jest.Mocked<Partial<NotificationsRepository>>;
  let userRepository: jest.Mocked<Partial<any>>;

  const existingUserId = '550e8400-e29b-41d4-a716-446655440000';
  const nonExistentUserId = '550e8400-e29b-41d4-a716-446655449999';

  beforeEach(async () => {
    notificationsRepository = {
      createNotification: jest.fn(async (data: any) => ({
        id: 'notif-uuid-1111',
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    };

    userRepository = {
      findOne: jest.fn(async ({ where: { id } }: any) => {
        if (id === existingUserId) {
          return { id: existingUserId, email: 'user@example.com' } as User;
        }
        return null;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        {
          provide: NotificationsRepository,
          useValue: notificationsRepository,
        },
        {
          provide: getRepositoryToken(User),
          useValue: userRepository,
        },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('should successfully publish a notification with valid payload and return sanitized DTO', async () => {
    const dto = {
      userId: existingUserId,
      module: 'ORDERS',
      type: 'ORDER_STATUS_CHANGED',
      title: 'Pedido listo',
      message: 'Tu pedido ha sido despachado.',
      referenceId: 'order-uuid-1234',
      referenceType: 'Order',
    };

    const result = await service.publish(dto);

    expect(result).toBeDefined();
    expect(result.id).toBe('notif-uuid-1111');
    expect(result.module).toBe('ORDERS');
    expect(result.isRead).toBe(false);
    expect(result.readAt).toBeNull();
    expect(result.priority).toBe(NotificationPriority.MEDIUM);
    expect(result.status).toBe(NotificationStatus.NEW);
    expect(result.referenceId).toBe('order-uuid-1234');
    expect(result.referenceType).toBe('Order');
  });

  it('should force isRead=false and readAt=null even if caller attempts override', async () => {
    const dto = {
      userId: existingUserId,
      module: 'INVENTORY',
      type: 'INVENTORY_LOW_STOCK',
      title: 'Stock bajo',
      message: 'Quedan 2 unidades.',
      isRead: true as any, // override attempt
      readAt: new Date() as any, // override attempt
    };

    const result = await service.publish(dto);

    expect(result.isRead).toBe(false);
    expect(result.readAt).toBeNull();
  });

  it('should throw NotFoundException if recipient userId does not exist', async () => {
    const dto = {
      userId: nonExistentUserId,
      module: 'ORDERS',
      type: 'ORDER_STATUS_CHANGED',
      title: 'Pedido listo',
      message: 'Tu pedido ha sido despachado.',
    };

    await expect(service.publish(dto as any)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('should throw BadRequestException if module is not in the ERP application catalog', async () => {
    const dto = {
      userId: existingUserId,
      module: 'INVALID_MODULE',
      type: 'ORDER_STATUS_CHANGED',
      title: 'Pedido listo',
      message: 'Tu pedido ha sido despachado.',
    };

    await expect(service.publish(dto as any)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should throw BadRequestException if referenceId is provided without referenceType', async () => {
    const dto = {
      userId: existingUserId,
      module: 'ORDERS',
      type: 'ORDER_STATUS_CHANGED',
      title: 'Pedido listo',
      message: 'Tu pedido ha sido despachado.',
      referenceId: 'order-uuid-1234',
      // referenceType missing
    };

    await expect(service.publish(dto as any)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should throw BadRequestException if referenceType is provided without referenceId', async () => {
    const dto = {
      userId: existingUserId,
      module: 'ORDERS',
      type: 'ORDER_STATUS_CHANGED',
      title: 'Pedido listo',
      message: 'Tu pedido ha sido despachado.',
      referenceType: 'Order',
      // referenceId missing
    };

    await expect(service.publish(dto as any)).rejects.toThrow(
      BadRequestException,
    );
  });
});
