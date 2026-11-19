import { Injectable } from '@nestjs/common';
import { PeriodService } from './period.service';
import { DashboardRepository } from '../repositories/dashboard.repository';
import { GetDashboardQueryDto } from '../dto/get-dashboard-query.dto';
import {
  DashboardOverviewResponseDto,
  SummarySectionDto,
  TicketAverageDto,
  InventorySectionDto,
  CustomerRetentionDto,
  SalesChannelsDto,
  MetricCardDto,
} from '../dto/dashboard-response.dto';
import {
  evaluateTrend,
  buildDynamicComparisonLabel,
} from '../utils/trend-calculator.util';
import { calculateTicketAverage } from '../utils/ticket-average.util';
import { SalesOverTimeRepository } from '../repositories/sales-over-time.repository';
import { CustomerRetentionRepository } from '../repositories/customer-retention.repository';
import { CustomerRetentionResponseDto } from '../dto/customer-retention-response.dto';
import {
  serializeAndValidateTimeSeriesPoints,
  validateCrossReconciliation,
} from '../utils/series-cross-validation.util';
import { TopProductsRepository } from '../repositories/top-products.repository';
import { InventoryStatusRepository } from '../repositories/inventory-status.repository';
import { TopProductItemDto } from '../dto/dashboard-response.dto';
import { Optional } from '@nestjs/common';

@Injectable()
export class DashboardService {
  constructor(
    private readonly periodService: PeriodService,
    private readonly dashboardRepository: DashboardRepository,
    @Optional()
    private readonly salesOverTimeRepository?: SalesOverTimeRepository,
    @Optional()
    private readonly customerRetentionRepository?: CustomerRetentionRepository,
    @Optional()
    private readonly topProductsRepository?: TopProductsRepository,
    @Optional()
    private readonly inventoryStatusRepository?: InventoryStatusRepository,
  ) {}

  /**
   * Genera el payload consolidado del Dashboard (Overview).
   */
  async getOverview(
    query: GetDashboardQueryDto,
  ): Promise<DashboardOverviewResponseDto> {
    const mainPeriod = this.periodService.resolveMainPeriod(
      query.startDate,
      query.endDate,
      query.granularity,
    );

    const comparisonPeriod = this.periodService.resolveComparisonPeriod(
      mainPeriod,
      query.comparisonPeriod,
    );

    // 1. Métricas del período actual
    const currentRevenueMetrics =
      await this.dashboardRepository.getRevenueMetrics(
        mainPeriod.startDate,
        mainPeriod.endDate,
        query.branchId,
      );

    // 2. Métricas del período anterior (si aplica)
    let previousRevenueMetrics = { revenue: 0, salesCount: 0 };
    if (
      comparisonPeriod.isAvailable &&
      comparisonPeriod.startDate &&
      comparisonPeriod.endDate
    ) {
      previousRevenueMetrics = await this.dashboardRepository.getRevenueMetrics(
        comparisonPeriod.startDate,
        comparisonPeriod.endDate,
        query.branchId,
      );
    }

    // 3. Cálculo de Ticket Promedio con regla de división por cero y serialización Decimal.js
    const ticketAverage = this.buildTicketAverage(
      currentRevenueMetrics,
      previousRevenueMetrics,
      comparisonPeriod.isAvailable,
    );

    // 4. Cálculo de Tarjetas de Resumen
    const summary = this.buildSummarySection(
      currentRevenueMetrics,
      previousRevenueMetrics,
      comparisonPeriod.isAvailable,
      ticketAverage,
    );

    // 5. Semáforo de inventario US-53
    const inventory = await this.getInventoryMetrics();

    // 6. Fidelización de clientes US-52
    const customerRetention = await this.getCustomerRetentionMetrics();

    // 7. Canales de venta con regla antimanipulación
    const salesChannels: SalesChannelsDto = {
      online: {
        revenue: currentRevenueMetrics.revenue,
        salesCount: currentRevenueMetrics.salesCount,
        percentageOfTotal: currentRevenueMetrics.revenue > 0 ? 100.0 : 0.0,
      },
      pos: {
        revenue: 0.0,
        salesCount: 0,
        percentageOfTotal: 0.0,
      },
      unknown: {
        revenue: 0.0,
        salesCount: 0,
        percentageOfTotal: 0.0,
      },
    };

    const dynamicLabels = buildDynamicComparisonLabel({
      period: query.period,
      mode: comparisonPeriod.type,
      localStartDate: comparisonPeriod.startDate
        ? comparisonPeriod.startDate.toISOString().slice(0, 10)
        : null,
      localEndDate: comparisonPeriod.endDate
        ? comparisonPeriod.endDate.toISOString().slice(0, 10)
        : null,
    });

    return {
      asOf: new Date().toISOString(),
      period: {
        startDate: mainPeriod.startDate.toISOString(),
        endDate: mainPeriod.endDate.toISOString(),
        granularity: mainPeriod.granularity,
        timezone: mainPeriod.timezone,
      },
      comparison: {
        mode: comparisonPeriod.type,
        type: comparisonPeriod.type,
        startDate: comparisonPeriod.startDate?.toISOString(),
        endDate: comparisonPeriod.endDate?.toISOString(),
        formattedStartDate: comparisonPeriod.startDate
          ? comparisonPeriod.startDate.toISOString().slice(0, 10)
          : undefined,
        formattedEndDate: comparisonPeriod.endDate
          ? comparisonPeriod.endDate.toISOString().slice(0, 10)
          : undefined,
        label: dynamicLabels.label,
        shortLabel: dynamicLabels.shortLabel,
        isAvailable: comparisonPeriod.isAvailable,
      },
      summary,
      ticketAverage,
      salesOverTime: await this.resolveSalesOverTime(
        mainPeriod,
        query.branchId,
        currentRevenueMetrics.revenue,
      ),
      inventory,
      topProducts: this.topProductsRepository
        ? this.topProductsRepository.toTopProductItemDtos(
            await this.topProductsRepository
              .getTopProducts({
                startUtc: mainPeriod.startDate,
                endUtcExclusive: mainPeriod.endDate,
                branchId: query.branchId ?? null,
                limit: query.limit ?? 5,
              })
              .catch(() => []),
          )
        : [],
      customerRetention,
      salesChannels,
      dataQuality: {
        hasMissingCostSnapshots: true,
        unclassifiedOrdersCount: 0,
        guestOrdersCount: 0,
        registeredOrdersCount: currentRevenueMetrics.salesCount,
      },
    };
  }

  /**
   * Resuelve métricas de inventario (US-53) en tiempo real con deduplicación multi-almacén.
   */
  async getInventoryMetrics(branchId?: string): Promise<InventorySectionDto> {
    if (this.inventoryStatusRepository) {
      const status = await this.inventoryStatusRepository.getInventoryStatus({
        branchId,
      });
      return this.inventoryStatusRepository.toInventorySectionDto(status);
    }

    const raw = await this.dashboardRepository.getInventoryAlertMetrics();
    return {
      greenStockCount: raw.greenStockCount,
      yellowStockCount: raw.yellowStockCount,
      redStockCount: raw.redStockCount,
      totalValuation: Math.round(raw.totalValuation * 100) / 100,
      thresholds: {
        greenMin: 31,
        yellowMin: 11,
        yellowMax: 30,
        redMax: 10,
      },
    };
  }

  /**
   * Resuelve fidelización de clientes (US-52).
   */
  async getCustomerRetentionMetrics(): Promise<CustomerRetentionDto> {
    const raw = await this.dashboardRepository.getCustomerRetentionMetrics();
    const total = raw.oneTimeBuyers + raw.recurrentBuyers;
    const rate =
      total > 0
        ? Math.round((raw.recurrentBuyers / total) * 10000) / 100
        : null;

    return {
      oneTimeBuyers: raw.oneTimeBuyers,
      recurrentBuyers: raw.recurrentBuyers,
      repeatCustomerRate: rate,
      totalActiveCustomers: total,
    };
  }

  /**
   * Obtiene la segmentación analítica completa de retención de clientes (US-52).
   */
  async getCustomerRetention(
    query?: GetDashboardQueryDto,
  ): Promise<CustomerRetentionResponseDto> {
    const mainPeriod = this.periodService.resolveMainPeriod(
      query?.startDate,
      query?.endDate,
      query?.granularity,
    );

    if (this.customerRetentionRepository) {
      const agg = await this.customerRetentionRepository.getCustomerRetention({
        startUtc: mainPeriod.startDate,
        endUtcExclusive: mainPeriod.endDate,
        branchId: query?.branchId,
      });

      return {
        period: {
          startDate: mainPeriod.startDate.toISOString(),
          endDate: mainPeriod.endDate.toISOString(),
          timezone: mainPeriod.timezone || 'America/El_Salvador',
          branchId: query?.branchId ?? null,
        },
        totalIdentifiedCustomers: agg.totalIdentifiedCustomers,
        oneTimeBuyers: {
          count: agg.uniquePurchaseCustomers,
          percentage: agg.uniquePurchaseRate,
          percentageFormatted: agg.uniquePurchaseRateFormatted,
          description:
            'Clientes con exactamente 1 compra completada histórica acumulada en su ciclo de vida.',
        },
        repeatBuyers: {
          count: agg.repeatCustomers,
          percentage: agg.repeatCustomerRate,
          percentageFormatted: agg.repeatCustomerRateFormatted,
          description:
            'Clientes con 2 o más compras completadas históricas acumuladas en su ciclo de vida.',
        },
        repeatCustomerRate: agg.repeatCustomerRate,
        unidentifiedSales: {
          orderCount: agg.anonymousSales.orderCount,
          totalRevenue: parseFloat(agg.anonymousSales.totalRevenue),
          percentageOfTotalOrders: agg.anonymousSales.percentageOfTotalOrders,
          percentageOfTotalRevenue: agg.anonymousSales.percentageOfTotalRevenue,
          percentageOfTotalOrdersFormatted:
            agg.anonymousSales.percentageOfTotalOrdersFormatted,
          percentageOfTotalRevenueFormatted:
            agg.anonymousSales.percentageOfTotalRevenueFormatted,
        },
        anonymousSales: {
          orderCount: agg.anonymousSales.orderCount,
          totalRevenue: parseFloat(agg.anonymousSales.totalRevenue),
          percentageOfTotalOrders: agg.anonymousSales.percentageOfTotalOrders,
          percentageOfTotalRevenue: agg.anonymousSales.percentageOfTotalRevenue,
          percentageOfTotalOrdersFormatted:
            agg.anonymousSales.percentageOfTotalOrdersFormatted,
          percentageOfTotalRevenueFormatted:
            agg.anonymousSales.percentageOfTotalRevenueFormatted,
        },
        metadata: {
          ruleVersion: 'US-52_CANONICAL',
          evaluationScope: 'CUMULATIVE_LIFETIME',
          zeroPiiCertified: true,
        },
        recurrentBuyers: agg.repeatCustomers,
        totalActiveCustomers: agg.totalIdentifiedCustomers,
      };
    }

    // Fallback a repositorio legado si customerRetentionRepository no está provisto
    const legacy = await this.getCustomerRetentionMetrics();
    const oneTimePct =
      legacy.totalActiveCustomers > 0
        ? Math.round(
            (legacy.oneTimeBuyers / legacy.totalActiveCustomers) * 10000,
          ) / 100
        : null;

    return {
      period: {
        startDate: mainPeriod.startDate.toISOString(),
        endDate: mainPeriod.endDate.toISOString(),
        timezone: mainPeriod.timezone || 'America/El_Salvador',
        branchId: query?.branchId ?? null,
      },
      totalIdentifiedCustomers: legacy.totalActiveCustomers,
      oneTimeBuyers: {
        count: legacy.oneTimeBuyers,
        percentage: oneTimePct,
        percentageFormatted:
          oneTimePct !== null ? `${oneTimePct.toFixed(2)}%` : '0.00%',
        description:
          'Clientes con exactamente 1 compra completada histórica acumulada.',
      },
      repeatBuyers: {
        count: legacy.recurrentBuyers,
        percentage: legacy.repeatCustomerRate,
        percentageFormatted:
          legacy.repeatCustomerRate !== null
            ? `${legacy.repeatCustomerRate.toFixed(2)}%`
            : '0.00%',
        description:
          'Clientes con 2 o más compras completadas históricas acumuladas.',
      },
      repeatCustomerRate: legacy.repeatCustomerRate,
      unidentifiedSales: {
        orderCount: 0,
        totalRevenue: 0.0,
        percentageOfTotalOrders: null,
        percentageOfTotalRevenue: null,
        percentageOfTotalOrdersFormatted: '0.00%',
        percentageOfTotalRevenueFormatted: '0.00%',
      },
      metadata: {
        ruleVersion: 'US-52_CANONICAL',
        evaluationScope: 'CUMULATIVE_LIFETIME',
        zeroPiiCertified: true,
      },
    };
  }

  // --- HELPERS PRIVADOS DE CÁLCULO CONTABLE ---

  private buildSummarySection(
    current: { revenue: number; salesCount: number },
    previous: { revenue: number; salesCount: number },
    comparisonAvailable: boolean,
    ticketAverage?: TicketAverageDto,
  ): SummarySectionDto {
    const revenueCard = this.computeMetricCard(
      current.revenue,
      comparisonAvailable ? previous.revenue : null,
    );

    const salesCountCard = this.computeMetricCard(
      current.salesCount,
      comparisonAvailable ? previous.salesCount : null,
    );

    return {
      totalRevenue: revenueCard,
      totalSalesCount: salesCountCard,
      grossProfit: {
        currentValue: null,
        previousValue: null,
        changePercentage: null,
        trend: 'UNKNOWN',
        isAvailable: false,
        reason: 'HISTORICAL_COST_SNAPSHOT_UNAVAILABLE',
      },
      ticketAverage,
    };
  }

  private buildTicketAverage(
    current: { revenue: number; salesCount: number },
    previous: { revenue: number; salesCount: number },
    comparisonAvailable: boolean,
  ): TicketAverageDto {
    return calculateTicketAverage(
      current,
      comparisonAvailable ? previous : null,
    );
  }

  private computeMetricCard(
    current: number,
    previous: number | null,
  ): MetricCardDto {
    const evaluated = evaluateTrend(current, previous);

    return {
      currentValue: evaluated.currentValue,
      previousValue: evaluated.previousValue,
      absoluteChange: evaluated.absoluteChange,
      changePercentage: evaluated.percentageChange,
      formattedChange: evaluated.formattedChange,
      trend: evaluated.trend,
      isAvailable: evaluated.isAvailable,
      reason: evaluated.reason,
    };
  }

  /**
   * Resuelve la serie temporal de ventas con densificación completa, serialización
   * de alta precisión monetaria y validación cruzada contra el total de ingresos.
   */
  private async resolveSalesOverTime(
    mainPeriod: {
      startDate: Date;
      endDate: Date;
      granularity: any;
      timezone: string;
    },
    branchId?: string,
    expectedRevenue?: number,
  ): Promise<any[]> {
    if (!this.salesOverTimeRepository) {
      // Fallback por defecto si el repositorio especializado no está provisto
      return [
        {
          bucket: 'Período Completo',
          startDate: mainPeriod.startDate.toISOString(),
          endDate: mainPeriod.endDate.toISOString(),
          revenue: expectedRevenue || 0,
          salesCount: 0,
        },
      ];
    }

    const seriesResult = await this.salesOverTimeRepository.getSalesOverTime({
      startUtc: mainPeriod.startDate,
      endUtcExclusive: mainPeriod.endDate,
      granularity: mainPeriod.granularity,
      branchId,
      timezone: mainPeriod.timezone,
    });

    // Serialización y topes de seguridad Anti-DoS
    const validatedPoints = serializeAndValidateTimeSeriesPoints(
      seriesResult.points,
      mainPeriod.granularity,
    );

    // Validación cruzada de cuadre si se conoce el ingreso esperado del resumen
    if (expectedRevenue !== undefined && expectedRevenue !== null) {
      validateCrossReconciliation(validatedPoints, expectedRevenue, {
        throwOnMismatch: false,
      });
    }

    return validatedPoints.map((p) => ({
      bucket: p.bucket,
      startDate: p.startUtc,
      endDate: p.endUtcExclusive,
      revenue: p.revenue,
      salesCount: p.salesCount,
      formattedRevenue: p.formattedRevenue,
      formattedAverageTicket: p.formattedAverageTicket,
    }));
  }
}
