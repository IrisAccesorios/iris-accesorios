import { DataSource } from 'typeorm';
import {
  DashboardRepository,
  SalesExtractionQueryParams,
} from './dashboard.repository';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';

describe('DashboardRepository - Consultas de Lectura Parametrizadas', () => {
  let repository: DashboardRepository;
  let mockDataSource: Partial<DataSource>;
  let mockQueryBuilder: any;

  beforeEach(() => {
    mockQueryBuilder = {
      withDeleted: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      innerJoinAndSelect: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      getRawOne: jest.fn(),
      getMany: jest.fn(),
    };

    mockDataSource = {
      getRepository: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
      }),
    };

    repository = new DashboardRepository(mockDataSource as DataSource);
  });

  describe('getRevenueMetrics', () => {
    it('debe filtrar exclusivamente por p.approved_at dentro de [startDate, endDate) y excluir o.created_at', async () => {
      mockQueryBuilder.getRawOne.mockResolvedValue({
        totalRevenue: '5400.50',
        totalSalesCount: '32',
      });

      const startDate = new Date('2026-10-01T06:00:00.000Z');
      const endDate = new Date('2026-11-01T06:00:00.000Z');

      const result = await repository.getRevenueMetrics(
        startDate,
        endDate,
        'branch-123',
      );

      expect(mockQueryBuilder.select).toHaveBeenCalledWith(
        'COALESCE(SUM(o.total_amount), 0)',
        'totalRevenue',
      );
      expect(mockQueryBuilder.addSelect).toHaveBeenCalledWith(
        'COUNT(o.id)',
        'totalSalesCount',
      );
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'p.status = :approvedStatus',
        { approvedStatus: PaymentStatus.APPROVED },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'o.status != :cancelledStatus',
        { cancelledStatus: 'CANCELLED' },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.approved_at IS NOT NULL',
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.approved_at >= :startDate',
        { startDate },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.approved_at < :endDate',
        { endDate },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'd.branch_id = :branchId',
        { branchId: 'branch-123' },
      );

      // Verificación de prohibición de created_at
      const allWhereCalls = [
        ...mockQueryBuilder.where.mock.calls,
        ...mockQueryBuilder.andWhere.mock.calls,
      ].map((call: any[]) => call[0]);
      for (const callArg of allWhereCalls) {
        expect(callArg).not.toContain('created_at');
      }

      expect(result).toEqual({ revenue: 5400.5, salesCount: 32 });
    });
  });

  describe('findEligibleOrdersForExtraction', () => {
    it('debe construir la consulta con withDeleted(), joins requeridos y filtros de elegibilidad APPROVED y NOT CANCELLED', async () => {
      const mockOrders = [
        {
          id: 'ord-1',
          payment: { id: 'p-1', status: PaymentStatus.APPROVED },
          items: [],
        },
      ];
      mockQueryBuilder.getMany.mockResolvedValue(mockOrders);

      const params: SalesExtractionQueryParams = {
        startDate: new Date('2026-10-01T00:00:00.000Z'),
        endDate: new Date('2026-10-31T23:59:59.999Z'),
        branchId: 'branch-uuid-san-salvador',
        limit: 50,
        offset: 0,
      };

      const result = await repository.findEligibleOrdersForExtraction(params);

      expect(mockQueryBuilder.withDeleted).toHaveBeenCalled();
      expect(mockQueryBuilder.innerJoinAndSelect).toHaveBeenCalledWith(
        'o.payment',
        'p',
      );
      expect(mockQueryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'o.items',
        'items',
      );
      expect(mockQueryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'items.product',
        'prod',
      );
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'p.status = :approvedStatus',
        { approvedStatus: PaymentStatus.APPROVED },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'o.status != :cancelledStatus',
        { cancelledStatus: 'CANCELLED' },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'd.branch_id = :branchId',
        { branchId: 'branch-uuid-san-salvador' },
      );
      expect(mockQueryBuilder.take).toHaveBeenCalledWith(50);
      expect(mockQueryBuilder.skip).toHaveBeenCalledWith(0);
      expect(result).toEqual(mockOrders);
    });
  });

  describe('findEligibleRefundsForExtraction', () => {
    it('debe construir la consulta para pagos REFUNDED con withDeleted() y ordenación por refunded_at', async () => {
      const mockPayments = [
        {
          id: 'p-ref-1',
          status: PaymentStatus.REFUNDED,
          refundedAt: new Date('2026-10-15T10:00:00.000Z'),
          order: { id: 'ord-1', items: [] },
        },
      ];
      mockQueryBuilder.getMany.mockResolvedValue(mockPayments);

      const params: SalesExtractionQueryParams = {
        startDate: new Date('2026-10-01T00:00:00.000Z'),
        endDate: new Date('2026-10-31T23:59:59.999Z'),
      };

      const result = await repository.findEligibleRefundsForExtraction(params);

      expect(mockQueryBuilder.withDeleted).toHaveBeenCalled();
      expect(mockQueryBuilder.innerJoinAndSelect).toHaveBeenCalledWith(
        'p.order',
        'o',
      );
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'p.status = :refundedStatus',
        { refundedStatus: PaymentStatus.REFUNDED },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.refunded_at IS NOT NULL',
      );
      expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith(
        'p.refunded_at',
        'ASC',
      );
      expect(result).toHaveLength(1);
      expect(result[0].order.id).toBe('ord-1');
      expect(result[0].payment.id).toBe('p-ref-1');
    });
  });
});
