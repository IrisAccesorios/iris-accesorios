import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateNotificationDto } from './create-notification.dto';
import { GetNotificationsQueryDto } from './get-notifications-query.dto';
import { MarkNotificationsAsReadDto } from './mark-notifications-as-read.dto';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';

describe('Notifications DTOs Validation Tests', () => {
  describe('CreateNotificationDto', () => {
    const validUuid = '550e8400-e29b-41d4-a716-446655440000';

    it('should pass validation with a valid complete payload', async () => {
      const dto = plainToInstance(CreateNotificationDto, {
        userId: validUuid,
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'Pedido actualizado',
        message: 'Tu pedido ha sido enviado.',
        priority: NotificationPriority.HIGH,
        status: NotificationStatus.NEW,
        referenceId: validUuid,
        referenceType: 'Order',
      });

      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('should fail if userId is not a valid UUID', async () => {
      const dto = plainToInstance(CreateNotificationDto, {
        userId: 'invalid-uuid',
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'Título',
        message: 'Mensaje',
      });

      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'userId')).toBe(true);
    });

    it('should fail if type is not in UPPER_SNAKE_CASE', async () => {
      const dto = plainToInstance(CreateNotificationDto, {
        userId: validUuid,
        module: 'ORDERS',
        type: 'order_status_changed', // lowercase
        title: 'Título',
        message: 'Mensaje',
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'type')).toBe(true);
    });

    it('should fail if priority is an invalid enum value', async () => {
      const dto = plainToInstance(CreateNotificationDto, {
        userId: validUuid,
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'Título',
        message: 'Mensaje',
        priority: 'ALTA' as any, // translated value
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'priority')).toBe(true);
    });

    it('should fail reference pair validation if referenceId is provided without referenceType', async () => {
      const dto = plainToInstance(CreateNotificationDto, {
        userId: validUuid,
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'Título',
        message: 'Mensaje',
        referenceId: validUuid,
        // referenceType missing
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'referenceId')).toBe(true);
    });

    it('should fail reference pair validation if referenceType is provided without referenceId', async () => {
      const dto = plainToInstance(CreateNotificationDto, {
        userId: validUuid,
        module: 'ORDERS',
        type: 'ORDER_STATUS_CHANGED',
        title: 'Título',
        message: 'Mensaje',
        referenceType: 'Order',
        // referenceId missing
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'referenceType')).toBe(true);
    });
  });

  describe('GetNotificationsQueryDto', () => {
    it('should set default values for page, limit, sortBy, and sortOrder', () => {
      const dto = plainToInstance(GetNotificationsQueryDto, {});
      expect(dto.page).toBe(1);
      expect(dto.limit).toBe(20);
      expect(dto.sortBy).toBe('createdAt');
      expect(dto.sortOrder).toBe('DESC');
    });

    it('should convert page and limit from query strings to numbers', async () => {
      const dto = plainToInstance(GetNotificationsQueryDto, {
        page: '2',
        limit: '50',
      });
      expect(dto.page).toBe(2);
      expect(dto.limit).toBe(50);

      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('should fail if limit exceeds 100', async () => {
      const dto = plainToInstance(GetNotificationsQueryDto, {
        limit: '150',
      });
      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'limit')).toBe(true);
    });

    it('should transform isRead string "true" to boolean true', async () => {
      const dto = plainToInstance(GetNotificationsQueryDto, {
        isRead: 'true',
      });
      expect(dto.isRead).toBe(true);

      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('should fail if isRead is an invalid string like "invalid"', async () => {
      const dto = plainToInstance(GetNotificationsQueryDto, {
        isRead: 'invalid',
      });
      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'isRead')).toBe(true);
    });

    it('should fail if sortBy is not in allowed fields list', async () => {
      const dto = plainToInstance(GetNotificationsQueryDto, {
        sortBy: 'invalidField' as any,
      });
      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'sortBy')).toBe(true);
    });

    it('should trim search string and transform empty string to undefined', () => {
      const dto = plainToInstance(GetNotificationsQueryDto, {
        search: '   ',
      });
      expect(dto.search).toBeUndefined();
    });
  });

  describe('MarkNotificationsAsReadDto', () => {
    const uuid1 = '550e8400-e29b-41d4-a716-446655440000';
    const uuid2 = '550e8400-e29b-41d4-a716-446655440001';

    it('should pass validation with a valid list of unique UUIDs', async () => {
      const dto = plainToInstance(MarkNotificationsAsReadDto, {
        notificationIds: [uuid1, uuid2],
      });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('should fail if notificationIds is empty', async () => {
      const dto = plainToInstance(MarkNotificationsAsReadDto, {
        notificationIds: [],
      });
      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'notificationIds')).toBe(true);
    });

    it('should fail if notificationIds contains duplicate UUIDs', async () => {
      const dto = plainToInstance(MarkNotificationsAsReadDto, {
        notificationIds: [uuid1, uuid1],
      });
      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'notificationIds')).toBe(true);
    });

    it('should fail if any element is not a valid UUID', async () => {
      const dto = plainToInstance(MarkNotificationsAsReadDto, {
        notificationIds: [uuid1, 'not-a-uuid'],
      });
      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'notificationIds')).toBe(true);
    });
  });
});
