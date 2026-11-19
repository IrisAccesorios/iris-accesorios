import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Order } from '../../orders/entities/order.entity';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { InventoryDetail } from '../../inventory/entities/inventory-detail.entity';
import { Customer } from '../../customers/entities/customer.entity';

export interface RevenueAggregationRaw {
  totalRevenue: string;
  totalSalesCount: string;
}

export interface InventoryTrafficLightRaw {
  greenCount: string;
  yellowCount: string;
  redCount: string;
  totalValuation: string;
}

export interface CustomerRetentionRaw {
  oneTimeCount: string;
  recurrentCount: string;
}

@Injectable()
export class DashboardRepository {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Consulta agregada de ingresos y cantidad de órdenes contabilizables
   * (Requiere Payment APPROVED y Order no cancelada).
   */
  async getRevenueMetrics(
    startDate: Date,
    endDate: Date,
    branchId?: string,
  ): Promise<{ revenue: number; salesCount: number }> {
    const qb = this.dataSource
      .getRepository(Order)
      .createQueryBuilder('o')
      .innerJoin(Payment, 'p', 'p.order_id = o.id')
      .select('COALESCE(SUM(o.total_amount), 0)', 'totalRevenue')
      .addSelect('COUNT(o.id)', 'totalSalesCount')
      .where('p.status = :approvedStatus', {
        approvedStatus: PaymentStatus.APPROVED,
      })
      .andWhere('o.status != :cancelledStatus', {
        cancelledStatus: 'CANCELLED',
      })
      .andWhere('p.approved_at IS NOT NULL')
      .andWhere('p.approved_at >= :startDate', { startDate })
      .andWhere('p.approved_at < :endDate', { endDate });

    if (branchId) {
      qb.innerJoin('o.delivery', 'd').andWhere('d.branch_id = :branchId', {
        branchId,
      });
    }

    const result = await qb.getRawOne<RevenueAggregationRaw>();

    return {
      revenue: parseFloat(result?.totalRevenue || '0'),
      salesCount: parseInt(result?.totalSalesCount || '0', 10),
    };
  }

  /**
   * Consulta agregada de inventario según semáforos US-53 (>30 verde, 11-30 amarillo, <=10 rojo)
   * y valuación total de inventario.
   */
  async getInventoryAlertMetrics(): Promise<{
    greenStockCount: number;
    yellowStockCount: number;
    redStockCount: number;
    totalValuation: number;
  }> {
    const raw = await this.dataSource
      .getRepository(InventoryDetail)
      .createQueryBuilder('id')
      .select('COUNT(CASE WHEN id.stock > 30 THEN 1 END)', 'greenCount')
      .addSelect(
        'COUNT(CASE WHEN id.stock >= 11 AND id.stock <= 30 THEN 1 END)',
        'yellowCount',
      )
      .addSelect('COUNT(CASE WHEN id.stock <= 10 THEN 1 END)', 'redCount')
      .addSelect('COALESCE(SUM(id.stock * id.unit_cost), 0)', 'totalValuation')
      .getRawOne<InventoryTrafficLightRaw>();

    return {
      greenStockCount: parseInt(raw?.greenCount || '0', 10),
      yellowStockCount: parseInt(raw?.yellowCount || '0', 10),
      redStockCount: parseInt(raw?.redCount || '0', 10),
      totalValuation: parseFloat(raw?.totalValuation || '0'),
    };
  }

  /**
   * Consulta agregada de fidelización de clientes (US-52: =1 única compra, >=2 recurrente).
   */
  async getCustomerRetentionMetrics(): Promise<{
    oneTimeBuyers: number;
    recurrentBuyers: number;
  }> {
    const raw = await this.dataSource
      .getRepository(Customer)
      .createQueryBuilder('c')
      .select('COUNT(CASE WHEN c.total_orders = 1 THEN 1 END)', 'oneTimeCount')
      .addSelect(
        'COUNT(CASE WHEN c.total_orders >= 2 THEN 1 END)',
        'recurrentCount',
      )
      .getRawOne<CustomerRetentionRaw>();

    return {
      oneTimeBuyers: parseInt(raw?.oneTimeCount || '0', 10),
      recurrentBuyers: parseInt(raw?.recurrentCount || '0', 10),
    };
  }

  /**
   * Consulta de lectura parametrizada para extraer órdenes elegibles para hechos de venta (SalesFact).
   */
  async findEligibleOrdersForExtraction(
    params: SalesExtractionQueryParams,
  ): Promise<Order[]> {
    const qb = this.dataSource
      .getRepository(Order)
      .createQueryBuilder('o')
      .withDeleted()
      .innerJoinAndSelect('o.payment', 'p')
      .leftJoinAndSelect('o.items', 'items')
      .leftJoinAndSelect('items.product', 'prod')
      .leftJoinAndSelect('o.delivery', 'd')
      .leftJoinAndSelect('o.customer', 'c')
      .where('p.status = :approvedStatus', {
        approvedStatus: PaymentStatus.APPROVED,
      })
      .andWhere('o.status != :cancelledStatus', {
        cancelledStatus: 'CANCELLED',
      })
      .andWhere('p.approved_at IS NOT NULL')
      .andWhere('p.approved_at >= :startDate', { startDate: params.startDate })
      .andWhere('p.approved_at < :endDate', { endDate: params.endDate });

    if (params.branchId) {
      qb.andWhere('d.branch_id = :branchId', { branchId: params.branchId });
    }

    qb.orderBy('p.approved_at', 'ASC');

    if (params.limit !== undefined) {
      qb.take(params.limit);
    }
    if (params.offset !== undefined) {
      qb.skip(params.offset);
    }

    return qb.getMany();
  }

  /**
   * Consulta de lectura parametrizada para extraer pagos reembolsados para hechos contables negativos.
   *
   * REGLAS:
   * - Solo pagos REFUNDED.
   * - Imputación temporal estricta por refunded_at.
   * - withDeleted() para consistencia ante bajas lógicas.
   */
  async findEligibleRefundsForExtraction(
    params: SalesExtractionQueryParams,
  ): Promise<Array<{ order: Order; payment: Payment }>> {
    const qb = this.dataSource
      .getRepository(Payment)
      .createQueryBuilder('p')
      .withDeleted()
      .innerJoinAndSelect('p.order', 'o')
      .leftJoinAndSelect('o.items', 'items')
      .leftJoinAndSelect('items.product', 'prod')
      .leftJoinAndSelect('o.delivery', 'd')
      .leftJoinAndSelect('o.customer', 'c')
      .where('p.status = :refundedStatus', {
        refundedStatus: PaymentStatus.REFUNDED,
      })
      .andWhere('p.refunded_at IS NOT NULL')
      .andWhere('p.refunded_at >= :startDate', { startDate: params.startDate })
      .andWhere('p.refunded_at <= :endDate', { endDate: params.endDate });

    if (params.branchId) {
      qb.andWhere('d.branch_id = :branchId', { branchId: params.branchId });
    }

    qb.orderBy('p.refunded_at', 'ASC');

    if (params.limit !== undefined) {
      qb.take(params.limit);
    }
    if (params.offset !== undefined) {
      qb.skip(params.offset);
    }

    const payments = await qb.getMany();
    return payments.map((payment) => ({
      order: payment.order,
      payment,
    }));
  }
}

/**
 * Parámetros de consulta parametrizada para extracción de hechos de venta.
 */
export interface SalesExtractionQueryParams {
  readonly startDate: Date;
  readonly endDate: Date;
  readonly branchId?: string;
  readonly limit?: number;
  readonly offset?: number;
}
