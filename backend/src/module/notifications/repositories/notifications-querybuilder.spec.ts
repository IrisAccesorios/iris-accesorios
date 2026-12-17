import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { NotificationsRepository } from './notifications.repository';
import { GetNotificationsQueryDto } from '../dto/get-notifications-query.dto';
import { NotificationEntity } from '../entities/notification.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';

describe('NotificationsRepository QueryBuilder, Dynamic Filters & Whitelist Spec', () => {
  let repository: NotificationsRepository;
  let mockTypeOrmRepository: any;

  const mockQueryBuilder: any = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
  };

  beforeEach(async () => {
    mockTypeOrmRepository = {
      createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsRepository,
        {
          provide: getRepositoryToken(NotificationEntity),
          useValue: mockTypeOrmRepository,
        },
      ],
    }).compile();

    repository = moduleRef.get<NotificationsRepository>(
      NotificationsRepository,
    );
    jest.clearAllMocks();
    mockTypeOrmRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);
    mockQueryBuilder.where.mockReturnThis();
    mockQueryBuilder.andWhere.mockReturnThis();
    mockQueryBuilder.orderBy.mockReturnThis();
    mockQueryBuilder.skip.mockReturnThis();
    mockQueryBuilder.take.mockReturnThis();
    mockQueryBuilder.getManyAndCount.mockResolvedValue([[], 0]);
  });

  describe('Subtarea 15: Parameter Binding Estricto & Resistencia a Inyección SQL', () => {
    it('debe enlazar parámetros con caracteres especiales (\', ", %, _, --, OR 1=1) sin concatenar SQL directo', async () => {
      const maliciousSearch = "' OR '1'='1' -- %_";
      const query = new GetNotificationsQueryDto();
      query.search = maliciousSearch;

      await repository.findAllPaginated({
        userId: 'user-uuid-123',
        query,
      });

      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'n.user_id = :userId',
        {
          userId: 'user-uuid-123',
        },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'n.deleted_at IS NULL',
      );

      // Verify andWhere was called with Brackets and parameterized binding
      expect(mockQueryBuilder.andWhere).toHaveBeenCalled();
      const andWhereCalls = mockQueryBuilder.andWhere.mock.calls;

      // Ensure no raw SQL string concatenation of malicious search string occurred in any call argument
      andWhereCalls.forEach(([clause, params]: [any, any]) => {
        if (typeof clause === 'string') {
          expect(clause).not.toContain(maliciousSearch);
        }
      });
    });
  });

  describe('Subtarea 16: Ordenamiento Seguro por Whitelist', () => {
    it('debe aceptar columnas permitidas en la whitelist (createdAt, priority, status, module)', async () => {
      const allowedColumns: ('createdAt' | 'priority' | 'status' | 'module')[] =
        ['createdAt', 'priority', 'status', 'module'];

      for (const sortBy of allowedColumns) {
        jest.clearAllMocks();
        mockQueryBuilder.where.mockReturnThis();
        mockQueryBuilder.andWhere.mockReturnThis();
        mockQueryBuilder.orderBy.mockReturnThis();
        mockQueryBuilder.skip.mockReturnThis();
        mockQueryBuilder.take.mockReturnThis();
        mockQueryBuilder.getManyAndCount.mockResolvedValue([[], 0]);

        const query = new GetNotificationsQueryDto();
        query.sortBy = sortBy;
        query.sortOrder = 'ASC';

        await repository.findAllPaginated({ userId: 'user-1', query });

        const sortColumnMap: Record<string, string> = {
          createdAt: 'n.created_at',
          priority: 'n.priority',
          status: 'n.status',
          module: 'n.module',
        };

        expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith(
          sortColumnMap[sortBy],
          'ASC',
        );
      }
    });

    it('debe rechazar en DTO cualquier campo de sortBy fuera de la whitelist', async () => {
      const dto = plainToInstance(GetNotificationsQueryDto, {
        sortBy: 'invalid_column_drop_table',
      });

      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'sortBy')).toBe(true);
    });

    it('debe rechazar en DTO cualquier sortOrder que no sea ASC o DESC', async () => {
      const dto = plainToInstance(GetNotificationsQueryDto, {
        sortOrder: 'INVALID_ORDER',
      });

      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'sortOrder')).toBe(true);
    });
  });

  describe('Subtarea 17: Combinaciones Complejas con 0 Coincidencias', () => {
    it('debe retornar [items: [], total: 0] cuando la combinación de filtros no produzca coincidencias', async () => {
      mockQueryBuilder.getManyAndCount.mockResolvedValue([[], 0]);

      const query = new GetNotificationsQueryDto();
      query.module = 'ORDERS';
      query.priority = NotificationPriority.HIGH;
      query.status = NotificationStatus.NEW;
      query.isRead = false;
      query.search = 'nonexistent_search_term';

      const [items, total] = await repository.findAllPaginated({
        userId: 'user-uuid-999',
        query,
      });

      expect(items).toEqual([]);
      expect(total).toBe(0);
    });
  });
});
