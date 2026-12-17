import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { TECHNICAL_NOTIFICATION_EVENTS } from '../constants/technical-events.constant';
import { NotificationPublisher } from '../interfaces/notification-publisher.interface';

describe('Decoupled Event Publisher Integration & Unit Tests (MVP)', () => {
  let service: NotificationsService;
  let notificationsRepository: jest.Mocked<Partial<NotificationsRepository>>;
  let userRepository: jest.Mocked<Partial<any>>;

  const validUserId = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
  const invalidUserId = '00000000-0000-0000-0000-000000000000';
  const sampleOrderUuid = 'c3017a9c-6659-4d5c-8a19-14a008c2a4f0';
  const sampleProductUuid = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
  const sampleCustomerUuid = '89224ee3-0797-4009-bf25-5e365020c6a5';

  beforeEach(async () => {
    notificationsRepository = {
      createNotification: jest.fn(async (data: any) => ({
        id: 'notif-uuid-generated',
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    };

    userRepository = {
      findOne: jest.fn(async ({ where: { id } }: any) => {
        if (id === validUserId) {
          return { id: validUserId, email: 'client@example.com' } as User;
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

  describe('1. Standardized Event Publishing by Module (ORDERS, INVENTORY, CUSTOMERS)', () => {
    it('Subtask 2: should publish ORDER_PENDING_CONFIRMATION with HIGH priority & ORDER reference', async () => {
      const result = await service.publish({
        userId: validUserId,
        module: 'ORDERS',
        type: TECHNICAL_NOTIFICATION_EVENTS.ORDER_PENDING_CONFIRMATION,
        title: 'Pedido pendiente de confirmación',
        message: `El pedido #${sampleOrderUuid} requiere confirmación de pago.`,
        priority: NotificationPriority.HIGH,
        referenceId: sampleOrderUuid,
        referenceType: 'ORDER',
      });

      expect(result).toBeDefined();
      expect(result.module).toBe('ORDERS');
      expect(result.priority).toBe(NotificationPriority.HIGH);
      expect(result.referenceType).toBe('ORDER');
      expect(result.referenceId).toBe(sampleOrderUuid);
      expect(notificationsRepository.createNotification).toHaveBeenCalled();
    });

    it('Subtask 3: should publish ORDER_READY_FOR_DISPATCH with MEDIUM priority & ORDER reference', async () => {
      const result = await service.publish({
        userId: validUserId,
        module: 'ORDERS',
        type: TECHNICAL_NOTIFICATION_EVENTS.ORDER_READY_FOR_DISPATCH,
        title: 'Pedido listo para despacho',
        message: `El pedido #${sampleOrderUuid} está empacado y listo.`,
        priority: NotificationPriority.MEDIUM,
        referenceId: sampleOrderUuid,
        referenceType: 'ORDER',
      });

      expect(result).toBeDefined();
      expect(result.module).toBe('ORDERS');
      expect(result.priority).toBe(NotificationPriority.MEDIUM);
      expect(result.referenceType).toBe('ORDER');
      expect(result.referenceId).toBe(sampleOrderUuid);
    });

    it('Subtask 4: should publish INVENTORY_OUT_OF_STOCK with HIGH priority & PRODUCT reference', async () => {
      const result = await service.publish({
        userId: validUserId,
        module: 'INVENTORY',
        type: TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_OUT_OF_STOCK,
        title: 'Producto agotado',
        message: `El producto #${sampleProductUuid} no tiene existencias.`,
        priority: NotificationPriority.HIGH,
        referenceId: sampleProductUuid,
        referenceType: 'PRODUCT',
      });

      expect(result).toBeDefined();
      expect(result.module).toBe('INVENTORY');
      expect(result.priority).toBe(NotificationPriority.HIGH);
      expect(result.referenceType).toBe('PRODUCT');
      expect(result.referenceId).toBe(sampleProductUuid);
    });

    it('Subtask 5: should publish INVENTORY_LOW_STOCK with HIGH priority & PRODUCT reference', async () => {
      const result = await service.publish({
        userId: validUserId,
        module: 'INVENTORY',
        type: TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_LOW_STOCK,
        title: 'Stock crítico',
        message: `El producto #${sampleProductUuid} tiene menos de 5 unidades.`,
        priority: NotificationPriority.HIGH,
        referenceId: sampleProductUuid,
        referenceType: 'PRODUCT',
      });

      expect(result).toBeDefined();
      expect(result.module).toBe('INVENTORY');
      expect(result.priority).toBe(NotificationPriority.HIGH);
      expect(result.referenceType).toBe('PRODUCT');
      expect(result.referenceId).toBe(sampleProductUuid);
    });

    it('Subtask 6: should publish CUSTOMER_REGISTERED with LOW priority & CUSTOMER reference', async () => {
      const result = await service.publish({
        userId: validUserId,
        module: 'CUSTOMERS',
        type: TECHNICAL_NOTIFICATION_EVENTS.CUSTOMER_REGISTERED,
        title: 'Bienvenido a la plataforma',
        message: `Cliente ${sampleCustomerUuid} se ha registrado exitosamente.`,
        priority: NotificationPriority.LOW,
        referenceId: sampleCustomerUuid,
        referenceType: 'CUSTOMER',
      });

      expect(result).toBeDefined();
      expect(result.module).toBe('CUSTOMERS');
      expect(result.priority).toBe(NotificationPriority.LOW);
      expect(result.referenceType).toBe('CUSTOMER');
      expect(result.referenceId).toBe(sampleCustomerUuid);
    });
  });

  describe('2. Validation & Error Handling (Subtasks 8, 10-14, 16)', () => {
    it('Subtask 8 & 16: should reject publication if target userId does not exist', async () => {
      await expect(
        service.publish({
          userId: invalidUserId,
          module: 'ORDERS',
          type: TECHNICAL_NOTIFICATION_EVENTS.ORDER_PENDING_CONFIRMATION,
          title: 'Prueba',
          message: 'Mensaje de prueba',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('Subtask 16: should reject incomplete reference (only referenceId provided)', async () => {
      await expect(
        service.publish({
          userId: validUserId,
          module: 'ORDERS',
          type: TECHNICAL_NOTIFICATION_EVENTS.ORDER_PENDING_CONFIRMATION,
          title: 'Prueba',
          message: 'Mensaje de prueba',
          referenceId: sampleOrderUuid,
          // referenceType omitted
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('Subtask 16: should reject incomplete reference (only referenceType provided)', async () => {
      await expect(
        service.publish({
          userId: validUserId,
          module: 'ORDERS',
          type: TECHNICAL_NOTIFICATION_EVENTS.ORDER_PENDING_CONFIRMATION,
          title: 'Prueba',
          message: 'Mensaje de prueba',
          referenceType: 'ORDER',
          // referenceId omitted
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('Subtasks 10-14: should reject publication for modules outside MVP whitelist (RETURNS, REVIEWS, OTHER)', async () => {
      const invalidModules = [
        'RETURNS',
        'REVIEWS',
        'OTHER',
        'PAYMENTS',
        'AUTH',
        'PRODUCTS',
      ];

      for (const invalidMod of invalidModules) {
        await expect(
          service.publish({
            userId: validUserId,
            module: invalidMod,
            type: 'SOME_EVENT',
            title: 'Test',
            message: 'Test message',
          }),
        ).rejects.toThrow(BadRequestException);
      }
    });
  });

  describe('3. Decoupled Architecture & Dependency Injection (Subtask 1, 15)', () => {
    it('should allow emitting events via NotificationPublisher interface without direct repository access', async () => {
      // Simulating a decoupled domain service calling publisher.publish via NotificationPublisher contract
      class OrderDomainService {
        constructor(private readonly publisher: NotificationPublisher) {}

        async handleOrderCreated(orderId: string, customerUserId: string) {
          return await this.publisher.publish({
            userId: customerUserId,
            module: 'ORDERS',
            type: TECHNICAL_NOTIFICATION_EVENTS.ORDER_PENDING_CONFIRMATION,
            title: 'Orden Creada',
            message: `Su orden #${orderId} ha sido creada.`,
            priority: NotificationPriority.HIGH,
            referenceId: orderId,
            referenceType: 'ORDER',
          });
        }
      }

      const orderDomainService = new OrderDomainService(service);
      const res = await orderDomainService.handleOrderCreated(
        sampleOrderUuid,
        validUserId,
      );

      expect(res).toBeDefined();
      expect(res.referenceId).toBe(sampleOrderUuid);
      expect(res.module).toBe('ORDERS');
    });
  });
});
