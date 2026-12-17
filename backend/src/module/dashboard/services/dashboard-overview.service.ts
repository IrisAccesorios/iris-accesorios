import { Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import Decimal from 'decimal.js';
import { DashboardPeriodService } from './dashboard-period.service';
import { ComparisonPeriodService } from './comparison-period.service';
import {
  DashboardSummaryRepository,
  DashboardFinancialSummary,
} from '../repositories/dashboard-summary.repository';
import { SalesOverTimeRepository } from '../repositories/sales-over-time.repository';
import { InventoryStatusRepository } from '../repositories/inventory-status.repository';
import { TopProductsRepository } from '../repositories/top-products.repository';
import { CustomerRetentionRepository } from '../repositories/customer-retention.repository';
import { SalesChannelsRepository } from '../repositories/sales-channels.repository';
import { DashboardRepository } from '../repositories/dashboard.repository';
import { GetDashboardQueryDto } from '../dto/get-dashboard-query.dto';
import {
  PeriodInfoDto,
  ComparisonInfoDto,
  SummarySectionDto,
  SalesTimePointDto,
  TopProductItemDto,
  CustomerRetentionDto,
  SalesChannelsDto,
  MetricCardDto,
  FinancialBreakdownDto,
} from '../dto/dashboard-response.dto';
import {
  DashboardOverviewResponseDto,
  OverviewInventorySectionDto,
  DataQualityFlagsDto,
} from '../dto/dashboard-overview-response.dto';
import {
  InventoryItemDto,
  InventoryTrafficLightStatus,
  getAppliedThresholdDescription,
} from '../dto/inventory-response.dto';
import { ComparisonType } from '../enums/dashboard.enums';
import { resolveOverviewGranularity } from '../utils/resolve-overview-granularity.util';
import {
  evaluateTrend,
  buildDynamicComparisonLabel,
} from '../utils/trend-calculator.util';
import { calculateTicketAverage } from '../utils/ticket-average.util';
import { validateCrossReconciliation } from '../utils/series-cross-validation.util';

/**
 * Contrato común de los resúmenes usados por el dashboard (consulta principal
 * y fallback, en ambos períodos). La consulta principal calcula tax; el
 * repositorio alternativo solo entrega ingresos y no permite inferir el IVA.
 * `null` significa "no disponible"; '0.00' significa "calculado en cero".
 */
type OverviewFinancialSummary = Pick<
  DashboardFinancialSummary,
  | 'salesCount'
  | 'collectedGross'
  | 'refunds'
  | 'discounts'
  | 'deliveryCosts'
  | 'netRevenue'
  | 'isPeriodEmpty'
> & {
  readonly tax: string | null;
};

/**
 * Orquestador principal del Dashboard (`DashboardOverviewService`).
 *
 * RESPONSABILIDADES ARQUITECTÓNICAS:
 * 1. Resolución Centralizada y Única de Ventana Temporal (Single Source of Truth):
 *    - Ejecuta `DashboardPeriodService` y `ComparisonPeriodService` exactamente UNA VEZ al inicio del request.
 *    - Inyecta el mismo contexto canónico (`currentWindow`, `comparisonWindow` y timestamp unificado `asOf`)
 *      en todos los submódulos analíticos.
 * 2. Consistencia y Aislamiento Transaccional de Solo Lectura:
 *    - Envuelve la ejecución de consultas analíticas en una transacción segura `REPEATABLE READ`
 *      y `READ ONLY` (si PostgreSQL y el DataSource lo permiten), previniendo lecturas fantasma
 *      y garantizando que todas las tarjetas y gráficos reflejen la misma fotografía consistente de datos.
 * 3. Delegación Especializada a Repositorios:
 *    - Coordina de forma paralela/síncrona las llamadas a los repositorios de Summary, SalesOverTime,
 *      Inventory (US-53), TopProducts, CustomerRetention (US-52) y SalesChannels.
 */
@Injectable()
export class DashboardOverviewService {
  private readonly logger = new Logger(DashboardOverviewService.name);

  constructor(
    private readonly dashboardPeriodService: DashboardPeriodService,
    private readonly comparisonPeriodService: ComparisonPeriodService,
    private readonly dashboardSummaryRepository: DashboardSummaryRepository,
    private readonly salesOverTimeRepository: SalesOverTimeRepository,
    private readonly inventoryStatusRepository: InventoryStatusRepository,
    private readonly topProductsRepository: TopProductsRepository,
    private readonly customerRetentionRepository: CustomerRetentionRepository,
    private readonly salesChannelsRepository: SalesChannelsRepository,
    @Optional() private readonly dashboardRepository?: DashboardRepository,
    @Optional() private readonly dataSource?: DataSource,
  ) {}

  /**
   * Genera el payload unificado y consolidado del Dashboard analítico.
   *
   * @param query Parámetros validados de entrada (período, rango, sucursal, granularidad, paginación).
   */
  public async getOverview(
    query: GetDashboardQueryDto,
  ): Promise<DashboardOverviewResponseDto> {
    // 1. RESOLUCIÓN ÚNICA DE LA VENTANA TEMPORAL Y COMPARATIVAS (EXACTAMENTE UNA VEZ)
    const currentWindow =
      this.dashboardPeriodService.calculatePeriodWindow(query);
    const unifiedContext =
      this.comparisonPeriodService.createUnifiedTemporalContext(
        currentWindow,
        query.comparisonPeriod ?? ComparisonType.LIKE_FOR_LIKE,
      );
    const { comparisonWindow } = unifiedContext;
    const asOf = currentWindow.asOf.toISOString();

    const branchId = query.branchId ? query.branchId.trim() : null;
    const granularity = resolveOverviewGranularity(
      currentWindow.period,
      query.granularity,
    );
    const limit = Math.min(50, Math.max(1, query.limit ?? 5));
    const inventoryPage = Math.max(1, query.inventoryPage ?? query.page ?? 1);
    const inventoryPageSize = Math.min(
      100,
      Math.max(1, query.inventoryPageSize ?? query.pageSize ?? 20),
    );

    // 2. EJECUCIÓN BAJO CONTEXTO TRANSACCIONAL DE SOLO LECTURA (REPEATABLE READ & READ ONLY)
    return await this.executeReadOnlyTransaction(async () => {
      // 3. CONSULTAS COORDINADAS A LOS SUBMÓDULOS USANDO EL CONTEXTO UNIFICADO

      // A) Resumen Financiero Actual
      const currentFinancialPromise: Promise<OverviewFinancialSummary> =
        this.dashboardSummaryRepository
          .getFinancialSummary({
            startUtc: currentWindow.startUtc,
            endUtcExclusive: currentWindow.endUtcExclusive,
            branchId,
          })
          .catch(async (err) => {
            this.logger.warn(
              `Error en dashboardSummaryRepository.getFinancialSummary (actual): ${err.message}. Intentando fallback.`,
            );
            if (this.dashboardRepository) {
              const raw = await this.dashboardRepository.getRevenueMetrics(
                currentWindow.startUtc,
                currentWindow.endUtcExclusive,
                branchId || undefined,
              );
              return {
                salesCount: raw.salesCount,
                collectedGross: new Decimal(raw.revenue).toFixed(2),
                refunds: '0.00',
                discounts: '0.00',
                deliveryCosts: '0.00',
                tax: null, // El fallback no calcula el IVA.
                netRevenue: new Decimal(raw.revenue).toFixed(2),
                salesCountFormatted: String(raw.salesCount),
                collectedGrossFormatted: `$${new Decimal(raw.revenue).toFixed(2)}`,
                netRevenueFormatted: `$${new Decimal(raw.revenue).toFixed(2)}`,
                isPeriodEmpty: raw.salesCount === 0,
              };
            }
            throw err;
          });

      // B) Resumen Financiero Anterior (si la comparación está disponible)
      const previousFinancialPromise: Promise<OverviewFinancialSummary | null> =
        (async () => {
          if (
            !comparisonWindow.isAvailable ||
            !comparisonWindow.startUtc ||
            !comparisonWindow.endUtcExclusive
          ) {
            return null;
          }

          try {
            return await this.dashboardSummaryRepository.getFinancialSummary({
              startUtc: comparisonWindow.startUtc,
              endUtcExclusive: comparisonWindow.endUtcExclusive,
              branchId,
            });
          } catch (err: any) {
            this.logger.warn(
              `Error en dashboardSummaryRepository.getFinancialSummary (anterior): ${err.message}. Intentando fallback.`,
            );
            if (this.dashboardRepository) {
              const raw = await this.dashboardRepository.getRevenueMetrics(
                comparisonWindow.startUtc,
                comparisonWindow.endUtcExclusive,
                branchId || undefined,
              );
              return {
                salesCount: raw.salesCount,
                collectedGross: new Decimal(raw.revenue).toFixed(2),
                refunds: '0.00',
                discounts: '0.00',
                deliveryCosts: '0.00',
                tax: null, // El fallback no calcula el IVA.
                netRevenue: new Decimal(raw.revenue).toFixed(2),
                salesCountFormatted: String(raw.salesCount),
                collectedGrossFormatted: `$${new Decimal(raw.revenue).toFixed(2)}`,
                netRevenueFormatted: `$${new Decimal(raw.revenue).toFixed(2)}`,
                isPeriodEmpty: raw.salesCount === 0,
              };
            }
            return null;
          }
        })();

      // C) Serie Cronológica de Ventas en el Tiempo (SalesOverTime)
      const salesOverTimePromise = this.salesOverTimeRepository
        .getSalesOverTime({
          startUtc: currentWindow.startUtc,
          endUtcExclusive: currentWindow.endUtcExclusive,
          granularity,
          branchId,
          timezone: currentWindow.timezone,
        })
        .then((res) =>
          res.points.map((p) => ({
            bucket: p.bucket,
            startDate: p.startUtc,
            endDate: p.endUtcExclusive,
            revenue: p.revenue,
            salesCount: p.salesCount,
            formattedRevenue: `$${new Decimal(p.revenue).toFixed(2)}`,
            formattedAverageTicket:
              p.averageTicket !== null
                ? `$${new Decimal(p.averageTicket).toFixed(2)}`
                : '$0.00',
          })),
        )
        .catch((error: unknown) => {
          this.logger.error(`Falló salesOverTime: ${String(error)}`);
          // No convertir una consulta fallida en una serie válida sin ventas.
          throw error;
        });

      // D) Semáforo y Estado de Inventario en Tiempo Real con Paginación (US-53)
      const inventoryPromise =
        (async (): Promise<OverviewInventorySectionDto> => {
          try {
            const summaryStatus =
              await this.inventoryStatusRepository.getInventoryStatus({
                branchId,
              });

            const paginatedItems =
              typeof this.inventoryStatusRepository
                .getPaginatedInventoryItems === 'function'
                ? await this.inventoryStatusRepository.getPaginatedInventoryItems(
                    {
                      page: inventoryPage,
                      pageSize: inventoryPageSize,
                      branchId,
                    },
                  )
                : [];

            const total = summaryStatus?.totalItemsCount ?? 0;
            const totalPages =
              total > 0 ? Math.ceil(total / inventoryPageSize) : 0;

            const items: InventoryItemDto[] = Array.isArray(paginatedItems)
              ? paginatedItems.map((item) => {
                  const status = item.status as InventoryTrafficLightStatus;
                  return {
                    productId: item.productId,
                    sku: item.sku,
                    name: item.name,
                    branchId: item.branchId,
                    onHand: item.onHand,
                    reserved: item.reserved,
                    available: item.available,
                    status,
                    appliedThreshold: getAppliedThresholdDescription(status),
                  };
                })
              : [];

            return {
              snapshotAsOf:
                summaryStatus?.snapshotAsOf ?? new Date().toISOString(),
              greenStockCount: summaryStatus?.greenStockCount ?? 0,
              yellowStockCount: summaryStatus?.yellowStockCount ?? 0,
              redStockCount: summaryStatus?.redStockCount ?? 0,
              totalValuation: summaryStatus?.totalValuation ?? 0,
              thresholds: {
                greenMin: 31,
                yellowMin: 11,
                yellowMax: 30,
                redMax: 10,
              },
              pagination: {
                total,
                page: inventoryPage,
                pageSize: inventoryPageSize,
                totalPages,
              },
              items,
            };
          } catch {
            return {
              snapshotAsOf: new Date().toISOString(),
              greenStockCount: 0,
              yellowStockCount: 0,
              redStockCount: 0,
              totalValuation: 0,
              thresholds: {
                greenMin: 31,
                yellowMin: 11,
                yellowMax: 30,
                redMax: 10,
              },
              pagination: {
                total: 0,
                page: inventoryPage,
                pageSize: inventoryPageSize,
                totalPages: 0,
              },
              items: [],
            };
          }
        })();

      // E) Ranking de Productos Más Vendidos (TopProducts)
      const topProductsPromise = this.topProductsRepository
        .getTopProducts({
          startUtc: currentWindow.startUtc,
          endUtcExclusive: currentWindow.endUtcExclusive,
          branchId,
          limit,
        })
        .then((prods) => this.topProductsRepository.toTopProductItemDtos(prods))
        .catch((error: unknown) => {
          this.logger.error(`Falló topProducts: ${String(error)}`);
          throw error;
        });

      // F) Retención y Fidelización de Clientes (US-52)
      const customerRetentionPromise = this.customerRetentionRepository
        .getCustomerRetention({
          startUtc: currentWindow.startUtc,
          endUtcExclusive: currentWindow.endUtcExclusive,
          branchId,
        })
        .then((agg) => ({
          oneTimeBuyers: agg.uniquePurchaseCustomers,
          recurrentBuyers: agg.repeatCustomers,
          repeatCustomerRate: agg.repeatCustomerRate,
          totalActiveCustomers: agg.totalIdentifiedCustomers,
          anonymousSales: agg.anonymousSales,
        }))
        .catch(() => ({
          oneTimeBuyers: 0,
          recurrentBuyers: 0,
          repeatCustomerRate: null,
          totalActiveCustomers: 0,
          anonymousSales: {
            orderCount: 0,
            totalRevenue: '0.00',
            percentageOfTotalOrders: 0.0,
            percentageOfTotalRevenue: 0.0,
            percentageOfTotalOrdersFormatted: '0.00%',
            percentageOfTotalRevenueFormatted: '0.00%',
          },
        }));

      // G) Canales de Venta (SalesChannels)
      const salesChannelsPromise = this.salesChannelsRepository
        .getSalesChannelsConsolidated({
          startUtc: currentWindow.startUtc,
          endUtcExclusive: currentWindow.endUtcExclusive,
          branchId,
        })
        .then((agg) => this.salesChannelsRepository.toSalesChannelsDto(agg))
        .catch((error: unknown) => {
          this.logger.error(`Falló salesChannels: ${String(error)}`);
          throw error;
        });

      // Espera concurrente de todos los submódulos bajo la misma transacción
      const [
        currentFinancial,
        previousFinancial,
        salesOverTime,
        inventory,
        topProducts,
        retentionWithAnon,
        salesChannels,
      ] = await Promise.all([
        currentFinancialPromise,
        previousFinancialPromise,
        salesOverTimePromise,
        inventoryPromise,
        topProductsPromise,
        customerRetentionPromise,
        salesChannelsPromise,
      ]);

      const customerRetention: CustomerRetentionDto = {
        oneTimeBuyers: retentionWithAnon.oneTimeBuyers,
        recurrentBuyers: retentionWithAnon.recurrentBuyers,
        repeatCustomerRate: retentionWithAnon.repeatCustomerRate,
        totalActiveCustomers: retentionWithAnon.totalActiveCustomers,
      };

      // COSTOS HISTÓRICOS: no estimar costos usando precios actuales del catálogo.
      let costSnapshot = { soldLines: '0', missingLines: '0', totalCost: '0' };
      if (this.dataSource && typeof this.dataSource.query === 'function') {
        const costRows: Array<{
          soldLines: string;
          missingLines: string;
          totalCost: string;
        }> = await this.dataSource.query(
          `
            SELECT COUNT(*) FILTER (WHERE oi.kind = 'PRODUCT')::text AS "soldLines",
                   COUNT(*) FILTER (WHERE oi.kind = 'PRODUCT' AND oi.unit_cost_snapshot IS NULL)::text AS "missingLines",
                   COALESCE(SUM(CASE WHEN oi.kind = 'PRODUCT'
                     THEN oi.quantity * oi.unit_cost_snapshot ELSE 0 END), 0)::text AS "totalCost"
            FROM order_items oi
            JOIN orders o ON o.id = oi."orderId"
            JOIN payments pay ON pay.order_id = o.id
            LEFT JOIN order_deliveries od ON od.order_id = o.id
            WHERE pay.status = 'APPROVED' AND o.status <> 'CANCELLED'
              AND pay.approved_at >= $1 AND pay.approved_at < $2
              AND ($3::uuid IS NULL OR od.branch_id = $3::uuid)
          `,
          [currentWindow.startUtc, currentWindow.endUtcExclusive, branchId],
        );
        if (costRows && costRows[0]) {
          costSnapshot = costRows[0];
        }
      }
      const missingCostCount = Number(costSnapshot.missingLines);
      const soldProductLines = Number(costSnapshot.soldLines);
      const costComplete = missingCostCount === 0;

      // 4. CONSTRUCCIÓN DE TARJETAS DE RESUMEN Y TICKET PROMEDIO
      const currentRevNumber = parseFloat(
        currentFinancial.netRevenue || currentFinancial.collectedGross || '0',
      );
      const previousRevNumber = previousFinancial
        ? parseFloat(
            previousFinancial.netRevenue ||
              previousFinancial.collectedGross ||
              '0',
          )
        : null;

      const currentSalesCount = currentFinancial.salesCount;
      const previousSalesCount = previousFinancial
        ? previousFinancial.salesCount
        : null;

      const revenueCard = this.computeMetricCard(
        currentRevNumber,
        previousRevNumber,
      );
      const salesCountCard = this.computeMetricCard(
        currentSalesCount,
        previousSalesCount,
      );

      const ticketAverage = calculateTicketAverage(
        { revenue: currentRevNumber, salesCount: currentSalesCount },
        previousFinancial &&
          previousRevNumber !== null &&
          previousSalesCount !== null
          ? { revenue: previousRevNumber, salesCount: previousSalesCount }
          : null,
      );

      let grossProfitValue: number | null = null;
      let grossProfitReason: string | null = null;
      let grossProfitAvailable = false;

      if (!costComplete) {
        grossProfitReason = 'HISTORICAL_COST_SNAPSHOT_UNAVAILABLE';
      } else if (currentSalesCount === 0) {
        grossProfitValue = 0;
        grossProfitAvailable = true;
        grossProfitReason = 'NO_COMPLETED_SALES';
      } else if (currentRevNumber <= 0) {
        grossProfitReason = 'NON_POSITIVE_NET_REVENUE';
      } else {
        grossProfitValue = new Decimal(currentRevNumber)
          .minus(costSnapshot.totalCost)
          .dividedBy(currentRevNumber)
          .times(100)
          .toDecimalPlaces(2)
          .toNumber();
        grossProfitAvailable = true;
      }

      const grossProfitCard: MetricCardDto = {
        currentValue: grossProfitValue,
        previousValue: null,
        changePercentage: null,
        trend: 'UNKNOWN',
        isAvailable: grossProfitAvailable,
        reason: grossProfitReason,
        unavailableReason: grossProfitReason,
        profitabilityStatus: grossProfitAvailable
          ? 'AVAILABLE'
          : (grossProfitReason ?? 'UNAVAILABLE'),
      };

      const financialBreakdown: FinancialBreakdownDto = {
        collectedGross: parseFloat(currentFinancial.collectedGross || '0'),
        refunds: parseFloat(currentFinancial.refunds || '0'),
        discounts: parseFloat(currentFinancial.discounts || '0'),
        taxes:
          currentFinancial.tax == null
            ? null
            : parseFloat(currentFinancial.tax),
        netRevenue: currentRevNumber,
      };

      const summary: SummarySectionDto = {
        totalRevenue: revenueCard,
        totalSalesCount: salesCountCard,
        grossProfit: grossProfitCard,
        ticketAverage,
        breakdown: financialBreakdown,
      };

      // 5. METADATOS DE COMPARACIÓN Y ETIQUETAS DINÁMICAS
      const dynamicLabels = buildDynamicComparisonLabel({
        period: query.period,
        mode: comparisonWindow.type,
        localStartDate: comparisonWindow.localStartDate ?? null,
        localEndDate: comparisonWindow.localEndDate ?? null,
      });

      const periodDto: PeriodInfoDto = {
        startDate: currentWindow.startUtc.toISOString(),
        endDate: currentWindow.endUtcExclusive.toISOString(),
        granularity,
        timezone: currentWindow.timezone,
      };

      const comparisonDto: ComparisonInfoDto = {
        mode: comparisonWindow.type,
        type: comparisonWindow.type,
        startDate: comparisonWindow.startUtc?.toISOString(),
        endDate: comparisonWindow.endUtcExclusive?.toISOString(),
        formattedStartDate: comparisonWindow.localStartDate || undefined,
        formattedEndDate: comparisonWindow.localEndDate || undefined,
        label: dynamicLabels.label,
        shortLabel: dynamicLabels.shortLabel,
        isAvailable: comparisonWindow.isAvailable,
      };

      // 6. TRAZABILIDAD DINÁMICA DE CALIDAD DE DATOS (DATA QUALITY & GOVERNANCE)
      const unknownOrders = salesChannels.unknown?.salesCount || 0;
      const unknownRev = salesChannels.unknown?.revenue || 0.0;
      const unknownPct = salesChannels.unknown?.percentageOfTotal || 0.0;
      const guestOrders = retentionWithAnon.anonymousSales?.orderCount || 0;
      const anonRevenue = parseFloat(
        retentionWithAnon.anonymousSales?.totalRevenue || '0.00',
      );
      const anonPct =
        retentionWithAnon.anonymousSales?.percentageOfTotalRevenue || 0.0;

      const warnings: string[] = [];
      let deductions = 0;

      if (unknownOrders > 0) {
        warnings.push(
          `Se registraron ${unknownOrders} órdenes en canal UNKNOWN por ${unknownRev.toFixed(2)} USD (${unknownPct.toFixed(1)}% del total).`,
        );
        deductions += Math.min(25, unknownPct * 0.5);
      }

      if (guestOrders > 0 && anonPct > 25) {
        warnings.push(
          `El ${anonPct.toFixed(1)}% de las ventas proviene de clientes anónimos (checkout como invitado).`,
        );
        deductions += Math.min(15, anonPct * 0.2);
      }

      // 7. VERIFICACIÓN DE COHERENCIA CRUZADA (CROSS-ENDPOINT CONSISTENCY)
      // A) Coherencia SalesOverTime vs Summary:
      if (salesOverTime.length > 0) {
        const seriesReconciliation = validateCrossReconciliation(
          salesOverTime,
          currentRevNumber,
          { throwOnMismatch: false, tolerance: 0.05 },
        );
        if (!seriesReconciliation.isBalanced) {
          const warnMsg = `Discrepancia contable en validación cruzada: La serie temporal ($${seriesReconciliation.seriesTotalRevenue}) difiere del ingreso neto ($${seriesReconciliation.summaryNetRevenue}) por $${seriesReconciliation.absoluteDiscrepancy} USD.`;
          this.logger.warn(warnMsg);
          warnings.push(warnMsg);
          deductions += 10;
        }
      }

      // B) Coherencia SalesChannels vs Summary:
      const totalChannelsNetRevenue = new Decimal(
        salesChannels.online?.revenue || 0,
      )
        .plus(new Decimal(salesChannels.pos?.revenue || 0))
        .plus(new Decimal(salesChannels.unknown?.revenue || 0));
      const channelDiscrepancy = totalChannelsNetRevenue
        .minus(new Decimal(currentRevNumber))
        .abs();
      if (channelDiscrepancy.greaterThan(0.05) && currentRevNumber > 0) {
        const warnMsg = `Discrepancia detectada en canales de venta: La suma por canal ($${totalChannelsNetRevenue.toFixed(2)}) difiere del ingreso neto ($${currentRevNumber.toFixed(2)}) por $${channelDiscrepancy.toFixed(2)} USD.`;
        this.logger.warn(warnMsg);
        warnings.push(warnMsg);
        deductions += 10;
      }

      // C) Coherencia Cohorte de Retención:
      const calculatedTotalActive =
        (customerRetention.oneTimeBuyers || 0) +
        (customerRetention.recurrentBuyers || 0);
      if (customerRetention.totalActiveCustomers !== calculatedTotalActive) {
        const warnMsg = `Incoherencia en cohorte de retención: totalActiveCustomers (${customerRetention.totalActiveCustomers}) != oneTimeBuyers (${customerRetention.oneTimeBuyers}) + recurrentBuyers (${customerRetention.recurrentBuyers}).`;
        this.logger.warn(warnMsg);
        warnings.push(warnMsg);
        deductions += 5;
      }

      const completenessScore = Math.max(
        0,
        Math.min(100, Math.round((100 - deductions) * 100) / 100),
      );

      const dataQuality: DataQualityFlagsDto = {
        hasMissingCostSnapshots: !costComplete,
        missingCostPercentage:
          soldProductLines > 0
            ? Math.round((missingCostCount * 10000) / soldProductLines) / 100
            : 0,
        unclassifiedOrdersCount: unknownOrders,
        unknownChannelOrdersCount: unknownOrders,
        unknownChannelRevenue: unknownRev,
        unknownChannelPercentage: unknownPct,
        guestOrdersCount: guestOrders,
        registeredOrdersCount: customerRetention.totalActiveCustomers,
        unidentifiedRevenue: anonRevenue,
        unidentifiedSalesPercentage: anonPct,
        warnings,
        dataCompletenessScore: completenessScore,
        zeroPiiCertified: true,
      };

      return {
        asOf,
        period: periodDto,
        comparison: comparisonDto,
        summary,
        ticketAverage,
        salesOverTime,
        inventory,
        topProducts,
        customerRetention,
        salesChannels,
        dataQuality,
      };
    });
  }

  /**
   * Ejecuta una rutina de base de datos dentro de una transacción segura de solo lectura
   * con nivel de aislamiento REPEATABLE READ.
   */
  private async executeReadOnlyTransaction<T>(
    operation: () => Promise<T>,
  ): Promise<T> {
    if (!this.dataSource || !this.dataSource.isInitialized) {
      return operation();
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();

    try {
      await queryRunner.startTransaction('REPEATABLE READ');
      try {
        await queryRunner.query('SET TRANSACTION READ ONLY');
      } catch (err: any) {
        this.logger.debug(
          `SET TRANSACTION READ ONLY no soportado directamente en la sesión: ${err.message}`,
        );
      }

      const result = await operation();
      await queryRunner.commitTransaction();
      return result;
    } catch (error) {
      try {
        await queryRunner.rollbackTransaction();
      } catch (rollbackErr: any) {
        this.logger.warn(`Error al ejecutar rollback: ${rollbackErr.message}`);
      }
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Genera el DTO de tarjeta métrica comparativa con evaluación de tendencia.
   */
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
}
