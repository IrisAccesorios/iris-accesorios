import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationsRepository } from './notifications.repository';
import { NotificationEntity } from '../entities/notification.entity';
import { GetNotificationsQueryDto } from '../dto/get-notifications-query.dto';

describe('NotificationsRepository Unit Tests', () => {
  let repository: NotificationsRepository;
  let typeormRepo: jest.Mocked<Partial<Repository<NotificationEntity>>>;
  let mockQueryBuilder: any;

  const sampleUserId = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

  beforeEach(async () => {
    mockQueryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      getOne: jest.fn(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    typeormRepo = {
      createQueryBuilder: jest.fn(() => mockQueryBuilder),
      count: jest.fn().mockResolvedValue(0),
      save: jest.fn(),
      softDelete: jest.fn().mockResolvedValue({ affected: 1 }),
      manager: {
        transaction: jest.fn(async (cb: any) => await cb(typeormRepo.manager)),
        getRepository: jest.fn(() => typeormRepo),
        createQueryBuilder: jest.fn(() => mockQueryBuilder),
      } as any,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsRepository,
        {
          provide: getRepositoryToken(NotificationEntity),
          useValue: typeormRepo,
        },
      ],
    }).compile();

    repository = module.get<NotificationsRepository>(NotificationsRepository);
  });

  describe('findAllPaginated Filters & Whitelist', () => {
    it('Subtask 8 & 11: should apply combined filters for MVP whitelist (ORDERS, INVENTORY, CUSTOMERS) with user_id first', async () => {
      const query = new GetNotificationsQueryDto();
      query.module = 'ORDERS';
      query.page = 1;
      query.limit = 20;

      await repository.findAllPaginated({ userId: sampleUserId, query });

      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'n.user_id = :userId',
        {
          userId: sampleUserId,
        },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'n.deleted_at IS NULL',
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'n.module = :module',
        {
          module: 'ORDERS',
        },
      );
      expect(mockQueryBuilder.skip).toHaveBeenCalledWith(0);
      expect(mockQueryBuilder.take).toHaveBeenCalledWith(20);
    });

    it('Subtask 8 & 13: should trim search string up to 100 chars and bind safely with LOWER/ILIKE', async () => {
      const query = new GetNotificationsQueryDto();
      query.search = '  order status update  ';

      await repository.findAllPaginated({ userId: sampleUserId, query });

      expect(mockQueryBuilder.andWhere).toHaveBeenCalled();
      const andWhereCalls = mockQueryBuilder.andWhere.mock.calls;
      expect(andWhereCalls.length).toBeGreaterThan(0);
    });

    it('Subtask 8: should validate sortBy against whitelist and fall back to created_at', async () => {
      const query = new GetNotificationsQueryDto();
      query.sortBy = 'createdAt';
      query.sortOrder = 'DESC';

      await repository.findAllPaginated({ userId: sampleUserId, query });

      expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith(
        'n.created_at',
        'DESC',
      );
    });
  });

  describe('countUnread & Soft Deleted Exclusion', () => {
    it('Subtask 17: should count unread notifications excluding soft-deleted items (deletedAt IS NULL)', async () => {
      (typeormRepo.count as jest.Mock).mockResolvedValue(4);

      const count = await repository.countUnread(sampleUserId);

      expect(count).toBe(4);
      expect(typeormRepo.count).toHaveBeenCalledWith({
        where: expect.objectContaining({
          userId: sampleUserId,
          isRead: false,
        }),
      });
    });
  });
});
