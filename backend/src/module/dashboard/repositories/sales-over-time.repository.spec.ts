import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { BadRequestException } from '@nestjs/common';
import { SalesOverTimeRepository } from './sales-over-time.repository';
import { DashboardGranularity } from '../enums/dashboard.enums';

describe('SalesOverTimeRepository', () => {
  let repository: SalesOverTimeRepository;
  let mockDataSource: Partial<DataSource>;

  beforeEach(async () => {
    mockDataSource = {
      getRepository: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue({
          innerJoin: jest.fn().mockReturnThis(),
          select: jest.fn().mockReturnThis(),
          addSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          groupBy: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          setParameters: jest.fn().mockReturnThis(),
          getRawMany: jest.fn().mockResolvedValue([]),
          getRawOne: jest.fn().mockResolvedValue({}),
        }),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SalesOverTimeRepository,
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    repository = module.get<SalesOverTimeRepository>(SalesOverTimeRepository);
  });

  it.each([
    [DashboardGranularity.HOUR, 'hour'],
    [DashboardGranularity.DAY, 'day'],
    [DashboardGranularity.MONTH, 'month'],
  ])(
    'usa el alias SQL entre comillas para granularidad %s',
    async (granularity, trunc) => {
      const builder = (
        mockDataSource.getRepository as jest.Mock
      )().createQueryBuilder();
      await repository.getSalesOverTime({
        startUtc: new Date('2026-10-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-02T06:00:00.000Z'),
        granularity,
      });
      expect(builder.select).toHaveBeenCalledWith(
        expect.stringContaining(`date_trunc('${trunc}'`),
        'timeBucket',
      );
      expect(builder.orderBy).toHaveBeenCalledWith('"timeBucket"', 'ASC');
    },
  );

  it('consulta las semanas del mes sin pasar por el alias timeBucket', async () => {
    const builder = (
      mockDataSource.getRepository as jest.Mock
    )().createQueryBuilder();
    await repository.getSalesOverTime({
      startUtc: new Date('2026-10-01T06:00:00.000Z'),
      endUtcExclusive: new Date('2026-11-01T06:00:00.000Z'),
      granularity: DashboardGranularity.WEEK,
    });
    expect(builder.getRawOne).toHaveBeenCalledTimes(1);
    expect(builder.orderBy).not.toHaveBeenCalled();
  });

  it('propaga un fallo SQL en vez de fingir una serie con cero ventas', async () => {
    const builder = (
      mockDataSource.getRepository as jest.Mock
    )().createQueryBuilder();
    builder.getRawMany.mockRejectedValueOnce(new Error('SQL TIMEBUCKET'));
    await expect(
      repository.getSalesOverTime({
        startUtc: new Date('2026-10-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-02T06:00:00.000Z'),
        granularity: DashboardGranularity.HOUR,
      }),
    ).rejects.toThrow('SQL TIMEBUCKET');
  });

  it('debe estar definido', () => {
    expect(repository).toBeDefined();
  });

  it('debe rechazar rangos de tiempo invertidos', async () => {
    const startUtc = new Date('2026-10-15T00:00:00.000Z');
    const endUtcExclusive = new Date('2026-10-10T00:00:00.000Z');

    await expect(
      repository.getSalesOverTime({
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.DAY,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('debe rechazar rangos mayores a 366 días (Anti-DoS)', async () => {
    const startUtc = new Date('2025-01-01T00:00:00.000Z');
    const endUtcExclusive = new Date('2026-06-01T00:00:00.000Z'); // > 500 días

    await expect(
      repository.getSalesOverTime({
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.DAY,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('debe retornar estructura densificada completa con zero-filling cuando la DB no retorna registros', async () => {
    const startUtc = new Date('2026-10-01T06:00:00.000Z');
    const endUtcExclusive = new Date('2026-10-08T06:00:00.000Z'); // 7 días

    const result = await repository.getSalesOverTime({
      startUtc,
      endUtcExclusive,
      granularity: DashboardGranularity.DAY,
    });

    expect(result.granularity).toBe(DashboardGranularity.DAY);
    expect(result.timezone).toBe('America/El_Salvador');
    expect(result.totalRevenue).toBe(0);
    expect(result.totalSalesCount).toBe(0);
    expect(result.points).toHaveLength(7);
    expect(result.points[0].revenue).toBe(0);
    expect(result.points[0].salesCount).toBe(0);
    expect(result.points[0].averageTicket).toBeNull();
  });
});
