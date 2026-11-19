import { BadRequestException } from '@nestjs/common';
import { DataSource, SelectQueryBuilder } from 'typeorm';
import {
  PaymentEligibilityService,
  PaymentEligibilityQueryBuilder,
  ELIGIBLE_PAYMENT_STATUSES,
  INELIGIBLE_PAYMENT_STATUSES,
} from './payment-eligibility.service';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import { Order } from '../../orders/entities/order.entity';

describe('PaymentEligibilityService & QueryBuilder', () => {
  let service: PaymentEligibilityService;

  beforeEach(() => {
    service = new PaymentEligibilityService();
  });

  describe('1. Identificación de Estados de Captura Reales', () => {
    it('debe reconocer como elegibles los estados que representan efectivo efectivamente cobrado', () => {
      expect(service.isPaymentStatusEligible(PaymentStatus.APPROVED)).toBe(
        true,
      );
      expect(service.isPaymentStatusEligible('APPROVED')).toBe(true);
      expect(service.isPaymentStatusEligible('approved')).toBe(true);
      expect(service.isPaymentStatusEligible('COMPLETED')).toBe(true);
      expect(service.isPaymentStatusEligible('completed')).toBe(true);
      expect(service.isPaymentStatusEligible('CAPTURED')).toBe(true);
      expect(service.isPaymentStatusEligible('captured')).toBe(true);
      expect(service.isPaymentStatusEligible('PAID')).toBe(true);
      expect(service.isPaymentStatusEligible('paid')).toBe(true);
    });

    it('debe excluir estrictamente intenciones de pago PENDING, FAILED, CANCELLED o carritos abandonados', () => {
      expect(service.isPaymentStatusEligible(PaymentStatus.PENDING)).toBe(
        false,
      );
      expect(service.isPaymentStatusEligible(PaymentStatus.FAILED)).toBe(false);
      expect(service.isPaymentStatusEligible(PaymentStatus.CANCELLED)).toBe(
        false,
      );
      expect(service.isPaymentStatusEligible(PaymentStatus.REFUNDED)).toBe(
        false,
      );
      expect(service.isPaymentStatusEligible('PENDING_PAYMENT')).toBe(false);
      expect(service.isPaymentStatusEligible('INITIATED')).toBe(false);
      expect(service.isPaymentStatusEligible('DECLINED')).toBe(false);
      expect(service.isPaymentStatusEligible(null)).toBe(false);
      expect(service.isPaymentStatusEligible(undefined)).toBe(false);
      expect(service.isPaymentStatusEligible('')).toBe(false);
    });

    it('debe validar la elegibilidad de la orden comercial (excluyendo CANCELLED)', () => {
      expect(service.isOrderEligible({ status: OrderStatus.NEW })).toBe(true);
      expect(service.isOrderEligible({ status: OrderStatus.ON_ROUTE })).toBe(
        true,
      );
      expect(
        service.isOrderEligible({ status: OrderStatus.READY_FOR_PICKUP }),
      ).toBe(true);
      expect(service.isOrderEligible({ status: OrderStatus.DELIVERED })).toBe(
        true,
      );
      expect(service.isOrderEligible({ status: OrderStatus.CANCELLED })).toBe(
        false,
      );
      expect(service.isOrderEligible({ status: 'cancelled' })).toBe(false);
      expect(service.isOrderEligible(null)).toBe(false);
      expect(service.isOrderEligible({})).toBe(false);
    });

    it('debe rechazar pagos con estados inelegibles mediante auditoría detallada', () => {
      for (const status of INELIGIBLE_PAYMENT_STATUSES) {
        const audit = service.auditPaymentEligibility({
          status,
          amount: 150.0,
          approvedAt: new Date('2026-10-05T14:30:00Z'),
        });
        expect(audit.isEligible).toBe(false);
        expect(audit.rejectionReason).toContain(
          'no califica como cobro efectivo',
        );
      }
    });

    it('debe rechazar pagos con montos menores o iguales a cero', () => {
      const zeroAudit = service.auditPaymentEligibility({
        status: PaymentStatus.APPROVED,
        amount: 0,
        approvedAt: new Date('2026-10-05T14:30:00Z'),
      });
      expect(zeroAudit.isEligible).toBe(false);
      expect(zeroAudit.rejectionReason).toContain('estrictamente positivo');

      const negativeAudit = service.auditPaymentEligibility({
        status: PaymentStatus.APPROVED,
        amount: -25.5,
        approvedAt: new Date('2026-10-05T14:30:00Z'),
      });
      expect(negativeAudit.isEligible).toBe(false);
    });
  });

  describe('2. Criterio de Temporalidad Financiera (capturedAt / approved_at)', () => {
    it('prohíbe tajantemente inferir el momento de venta de createdAt si approvedAt está ausente', () => {
      // Simula pago con createdAt presente pero approvedAt ausente
      const audit = service.auditPaymentEligibility({
        status: PaymentStatus.APPROVED,
        amount: 200.0,
        approvedAt: null,
      });

      expect(audit.isEligible).toBe(false);
      expect(audit.capturedAt).toBeNull();
      expect(audit.rejectionReason).toContain('Fecha contable de captura');
      expect(audit.rejectionReason).toContain('ausente');
    });

    it('debe validar que el pago se ubica dentro de los límites UTC semi-abiertos [startUtc, endUtcExclusive)', () => {
      const window = {
        startUtc: new Date('2026-10-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T06:00:00.000Z'),
      };

      // 1. Exactamente en el inicio inclusivo (startUtc) -> Elegible
      expect(
        service.isPaymentCapturedInWindow(
          { approvedAt: new Date('2026-10-01T06:00:00.000Z') },
          window,
        ),
      ).toBe(true);

      // 2. En medio del período -> Elegible
      expect(
        service.isPaymentCapturedInWindow(
          { approvedAt: new Date('2026-10-15T12:00:00.000Z') },
          window,
        ),
      ).toBe(true);

      // 3. Un milisegundo antes de la frontera superior exclusiva -> Elegible
      expect(
        service.isPaymentCapturedInWindow(
          { approvedAt: new Date('2026-11-01T05:59:59.999Z') },
          window,
        ),
      ).toBe(true);

      // 4. Exactamente en el límite superior exclusivo (endUtcExclusive) -> INELIGIBLE (evita doble conteo)
      expect(
        service.isPaymentCapturedInWindow(
          { approvedAt: new Date('2026-11-01T06:00:00.000Z') },
          window,
        ),
      ).toBe(false);

      // 5. Antes de startUtc -> INELIGIBLE
      expect(
        service.isPaymentCapturedInWindow(
          { approvedAt: new Date('2026-10-01T05:59:59.999Z') },
          window,
        ),
      ).toBe(false);

      // 6. Después de endUtcExclusive -> INELIGIBLE
      expect(
        service.isPaymentCapturedInWindow(
          { approvedAt: new Date('2026-11-02T00:00:00.000Z') },
          window,
        ),
      ).toBe(false);
    });

    it('debe admitir el alias capturedAt alternativo al approvedAt', () => {
      const window = {
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-31T23:59:59.999Z'),
      };

      expect(
        service.isPaymentCapturedInWindow(
          { capturedAt: new Date('2026-10-10T10:00:00.000Z') },
          window,
        ),
      ).toBe(true);
    });

    it('debe rechazar ventanas temporales con cronología invertida o fechas inválidas', () => {
      const start = new Date('2026-10-10T00:00:00Z');
      const endInverted = new Date('2026-10-05T00:00:00Z');

      expect(() => service.validateTimeWindow(start, endInverted)).toThrow(
        BadRequestException,
      );

      const invalidDate = new Date('invalido');
      expect(() => service.validateTimeWindow(invalidDate, start)).toThrow(
        BadRequestException,
      );
    });
  });

  describe('3. QueryBuilder de TypeORM con Cláusulas Financieras', () => {
    let mockQb: any;
    let mockDataSource: Partial<DataSource>;

    beforeEach(() => {
      mockQb = {
        expressionMap: { joinAttributes: [] },
        innerJoin: jest
          .fn()
          .mockImplementation((entityOrTable, alias, condition) => {
            mockQb.expressionMap.joinAttributes.push({
              alias: { name: alias },
            });
            return mockQb;
          }),
        andWhere: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn(),
      };

      mockDataSource = {
        getRepository: jest.fn().mockReturnValue({
          createQueryBuilder: jest.fn().mockReturnValue(mockQb),
        }),
      };
    });

    it('debe aplicar filtros estrictos: p.status IN (...), o.status != CANCELLED, p.approved_at semi-abierto y NO o.created_at', () => {
      const startUtc = new Date('2026-10-01T06:00:00.000Z');
      const endUtcExclusive = new Date('2026-11-01T06:00:00.000Z');

      const builder = PaymentEligibilityQueryBuilder.from(
        mockQb as SelectQueryBuilder<Order>,
      )
        .forWindow(startUtc, endUtcExclusive)
        .forBranch('branch-san-salvador');

      builder.applyCriteria();

      // Verifica Join de payments
      expect(mockQb.innerJoin).toHaveBeenCalledWith(
        expect.anything(),
        'p',
        'p.order_id = o.id',
      );

      // Verifica Join de sucursal
      expect(mockQb.innerJoin).toHaveBeenCalledWith('o.delivery', 'd');
      expect(mockQb.andWhere).toHaveBeenCalledWith('d.branch_id = :branchId', {
        branchId: 'branch-san-salvador',
      });

      // Verifica Estados de Pago Verificables
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        'p.status IN (:...eligiblePaymentStatuses)',
        { eligiblePaymentStatuses: ELIGIBLE_PAYMENT_STATUSES },
      );

      // Verifica Exclusión de Órdenes Canceladas
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        'o.status != :cancelledOrderStatus',
        { cancelledOrderStatus: OrderStatus.CANCELLED },
      );

      // Verifica Imputación Temporal Estricta por approved_at (NUNCA created_at)
      expect(mockQb.andWhere).toHaveBeenCalledWith('p.approved_at IS NOT NULL');
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        'p.approved_at >= :accountingStartUtc',
        { accountingStartUtc: startUtc },
      );
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        'p.approved_at < :accountingEndUtcExclusive',
        { accountingEndUtcExclusive: endUtcExclusive },
      );

      // Comprobación de integridad: NINGUNA llamada debe haber usado created_at
      const allWhereCalls = mockQb.andWhere.mock.calls.map((c: any[]) => c[0]);
      for (const callArg of allWhereCalls) {
        expect(callArg).not.toContain('created_at');
      }
    });

    it('debe construir y ejecutar la agregación contable retornando ingresos y conteo de ventas', async () => {
      mockQb.getRawOne.mockResolvedValue({
        totalRevenue: '12450.75',
        totalSalesCount: '87',
      });

      const startUtc = new Date('2026-10-01T06:00:00.000Z');
      const endUtcExclusive = new Date('2026-11-01T06:00:00.000Z');

      const builder = PaymentEligibilityQueryBuilder.create(
        mockDataSource as DataSource,
        'o',
      ).forWindow(startUtc, endUtcExclusive);

      const metrics = await builder.executeAggregation();

      expect(mockQb.select).toHaveBeenCalledWith(
        'COALESCE(SUM(o.total_amount), 0)',
        'totalRevenue',
      );
      expect(mockQb.addSelect).toHaveBeenCalledWith(
        'COUNT(o.id)',
        'totalSalesCount',
      );
      expect(metrics.revenue).toBe(12450.75);
      expect(metrics.salesCount).toBe(87);
    });

    it('debe manejar agregaciones vacías retornando 0 y 0 de forma segura', async () => {
      mockQb.getRawOne.mockResolvedValue(null);

      const startUtc = new Date('2026-10-01T06:00:00.000Z');
      const endUtcExclusive = new Date('2026-11-01T06:00:00.000Z');

      const result = await service.getRevenueMetrics(
        mockDataSource as DataSource,
        { startUtc, endUtcExclusive },
      );

      expect(result.revenue).toBe(0);
      expect(result.salesCount).toBe(0);
    });
  });
});
