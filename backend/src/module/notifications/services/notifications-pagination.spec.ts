import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from '../repositories/notifications.repository';
import { User } from '../../users/entities/user.entity';
import { GetNotificationsQueryDto } from '../dto/get-notifications-query.dto';
import { NotificationEntity } from '../entities/notification.entity';

describe('Notifications Pagination & Bounds Unit Tests', () => {
  let service: NotificationsService;
  let notificationsRepository: jest.Mocked<Partial<NotificationsRepository>>;

  const mockUserId = '8e52a46e-1d37-4d9a-9e1e-913a48e71569';

  beforeEach(async () => {
    notificationsRepository = {
      findAllPaginated: jest.fn(),
      countUnread: jest.fn(async () => 0),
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
          useValue: {},
        },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  describe('1. Server-side Pagination & Metadata Math (Subtasks 4, 5, 16)', () => {
    it('Subtask 16: should compute page 1 (first page) with total = 45 and limit = 20 -> totalPages = 3', async () => {
      const mockItems = Array.from({ length: 20 }, (_, i) => ({
        id: `notif-${i + 1}`,
      })) as NotificationEntity[];

      (notificationsRepository.findAllPaginated as jest.Mock).mockResolvedValue([
        mockItems,
        45,
      ]);

      const query: GetNotificationsQueryDto = { page: 1, limit: 20 } as any;
      const result = await service.findAll(mockUserId, query);

      expect(result.items).toHaveLength(20);
      expect(result.meta.total).toBe(45);
      expect(result.meta.totalPages).toBe(3);
      expect(result.meta.page).toBe(1);
      expect(result.meta.limit).toBe(20);
    });

    it('Subtask 16: should compute page 2 (middle page) correctly with total = 45 and limit = 20', async () => {
      const mockItems = Array.from({ length: 20 }, (_, i) => ({
        id: `notif-${i + 21}`,
      })) as NotificationEntity[];

      (notificationsRepository.findAllPaginated as jest.Mock).mockResolvedValue([
        mockItems,
        45,
      ]);

      const query: GetNotificationsQueryDto = { page: 2, limit: 20 } as any;
      const result = await service.findAll(mockUserId, query);

      expect(result.items).toHaveLength(20);
      expect(result.meta.total).toBe(45);
      expect(result.meta.totalPages).toBe(3);
      expect(result.meta.page).toBe(2);
    });

    it('Subtask 16: should compute page 3 (last page) with 5 remaining items', async () => {
      const mockItems = Array.from({ length: 5 }, (_, i) => ({
        id: `notif-${i + 41}`,
      })) as NotificationEntity[];

      (notificationsRepository.findAllPaginated as jest.Mock).mockResolvedValue([
        mockItems,
        45,
      ]);

      const query: GetNotificationsQueryDto = { page: 3, limit: 20 } as any;
      const result = await service.findAll(mockUserId, query);

      expect(result.items).toHaveLength(5);
      expect(result.meta.total).toBe(45);
      expect(result.meta.totalPages).toBe(3);
      expect(result.meta.page).toBe(3);
    });

    it('Subtask 5: should return items: [] when page > totalPages, keeping metadata coherent', async () => {
      (notificationsRepository.findAllPaginated as jest.Mock).mockResolvedValue([
        [],
        45,
      ]);

      const query: GetNotificationsQueryDto = { page: 99, limit: 20 } as any;
      const result = await service.findAll(mockUserId, query);

      expect(result.items).toHaveLength(0);
      expect(result.meta.total).toBe(45);
      expect(result.meta.totalPages).toBe(3);
      expect(result.meta.page).toBe(99);
      expect(result.meta.limit).toBe(20);
    });
  });

  describe('2. Empty Collection Handling (Subtask 6, 7, 17)', () => {
    it('Subtask 17: should return 200 structure with items: [] and meta.total = 0, totalPages = 0 when collection is empty', async () => {
      (notificationsRepository.findAllPaginated as jest.Mock).mockResolvedValue([
        [],
        0,
      ]);

      const query: GetNotificationsQueryDto = { page: 1, limit: 20 } as any;
      const result = await service.findAll(mockUserId, query);

      expect(result.items).toEqual([]);
      expect(result.meta.total).toBe(0);
      expect(result.meta.totalPages).toBe(0);
      expect(result.meta.page).toBe(1);
      expect(result.meta.limit).toBe(20);
    });
  });

  describe('3. DTO Limit Protection & Validation Bounds (Subtask 2, 13, 16)', () => {
    it('Subtask 16: should reject limit > 100 with class-validator validation error', async () => {
      const dtoPlain = { page: 1, limit: 101 };
      const dtoInstance = plainToInstance(GetNotificationsQueryDto, dtoPlain);
      const errors = await validate(dtoInstance);

      expect(errors.length).toBeGreaterThan(0);
      const limitError = errors.find((e) => e.property === 'limit');
      expect(limitError).toBeDefined();
      expect(Object.values(limitError!.constraints!)[0]).toContain(
        'limit no puede ser mayor a 100',
      );
    });

    it('Subtask 2: should accept maximum valid limit = 100', async () => {
      const dtoPlain = { page: 1, limit: 100 };
      const dtoInstance = plainToInstance(GetNotificationsQueryDto, dtoPlain);
      const errors = await validate(dtoInstance);

      expect(errors).toHaveLength(0);
      expect(dtoInstance.limit).toBe(100);
    });

    it('Subtask 2: should reject page < 1 with class-validator validation error', async () => {
      const dtoPlain = { page: 0, limit: 20 };
      const dtoInstance = plainToInstance(GetNotificationsQueryDto, dtoPlain);
      const errors = await validate(dtoInstance);

      expect(errors.length).toBeGreaterThan(0);
      const pageError = errors.find((e) => e.property === 'page');
      expect(pageError).toBeDefined();
    });
  });
});
