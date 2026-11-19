import { Injectable, Logger } from '@nestjs/common';
import Decimal from 'decimal.js';
import {
  TopProductsRepository,
  TopProductsQueryOptions,
  TopProductAggregate,
} from '../repositories/top-products.repository';
import {
  TopProductsResponseDto,
  TopProductItemResponseDto,
  TopProductsPeriodDto,
  TopProductsSummaryDto,
  DemandCategory,
  calculateDemandCategory,
} from '../dto/top-products-response.dto';
import { TopProductItemDto } from '../dto/dashboard-response.dto';

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -7,
  toExpPos: 21,
});

/**
 * Opciones para la ejecución del servicio de transformación del ranking de productos.
 */
export interface GetTopProductsServiceOptions {
  readonly startUtc: Date;
  readonly endUtcExclusive: Date;
  readonly branchId?: string | null;
  readonly limit?: number;
  readonly timezone?: string;
  readonly baseCurrency?: string;
}

/**
 * Servicio de Dominio para la agregación, transformación y clasificación de Productos Más Vendidos.
 *
 * RESPONSABILIDADES:
 * 1. Transformación canónica al DTO oficial `TopProductsResponseDto`.
 * 2. Cálculo de cuota de volumen (volumeShare) e ingresos (contributionPercentage).
 * 3. Asignación de la categoría de demanda analítica (`DemandCategory: HIGH, MEDIUM, LOW`).
 * 4. Control del denominador cero en períodos sin ventas de mercancías.
 * 5. Serialización con precisión fija en cadenas de texto para evitar inconsistencias de redondeo.
 */
@Injectable()
export class TopProductsService {
  private readonly logger = new Logger(TopProductsService.name);

  public static readonly DEFAULT_TIMEZONE = 'America/El_Salvador';
  public static readonly DEFAULT_CURRENCY = 'USD';
  public static readonly DEFAULT_LIMIT = 5;

  constructor(private readonly topProductsRepository: TopProductsRepository) {}

  /**
   * Obtiene y transforma el ranking de productos más vendidos para la API.
   */
  public async getTopProductsMetrics(
    options: GetTopProductsServiceOptions,
  ): Promise<TopProductsResponseDto> {
    const timezone = options.timezone ?? TopProductsService.DEFAULT_TIMEZONE;
    const baseCurrency =
      options.baseCurrency ?? TopProductsService.DEFAULT_CURRENCY;
    const limit = options.limit ?? TopProductsService.DEFAULT_LIMIT;

    const repositoryOptions: TopProductsQueryOptions = {
      startUtc: options.startUtc,
      endUtcExclusive: options.endUtcExclusive,
      branchId: options.branchId ?? null,
      baseCurrency,
      limit,
    };

    const aggregates =
      await this.topProductsRepository.getTopProducts(repositoryOptions);

    const periodDto: TopProductsPeriodDto = {
      startDate: options.startUtc.toISOString(),
      endDate: options.endUtcExclusive.toISOString(),
      timezone,
      branchId: options.branchId ?? null,
    };

    return this.transformToResponseDto(aggregates, periodDto);
  }

  /**
   * Transforma el arreglo de agregados crudos al contrato oficial `TopProductsResponseDto`.
   */
  public transformToResponseDto(
    aggregates: TopProductAggregate[],
    period: TopProductsPeriodDto,
  ): TopProductsResponseDto {
    const isPeriodEmpty = !aggregates || aggregates.length === 0;

    let totalUnitsSold = 0;
    let totalNetSalesDec = new Decimal(0);

    for (const agg of aggregates) {
      totalUnitsSold += agg.unitsSold;
      totalNetSalesDec = totalNetSalesDec.plus(
        Decimal.max(0, new Decimal(agg.netSales || '0')),
      );
    }

    const products: TopProductItemResponseDto[] = aggregates.map((agg) => {
      const netSalesDec = Decimal.max(0, new Decimal(agg.netSales || '0'));

      // Cálculo de participación en volumen (unidades)
      let volumeShare: number | null = null;
      let volumeShareFormatted = '0.00%';
      if (totalUnitsSold > 0) {
        const shareDec = new Decimal(agg.unitsSold)
          .dividedBy(totalUnitsSold)
          .times(100)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
        volumeShare = shareDec.toNumber();
        volumeShareFormatted = `${shareDec.toFixed(2)}%`;
      }

      // Cálculo de contribución en ingresos (net sales)
      let contributionPercentage: number | null = null;
      let contributionPercentageFormatted = '0.00%';
      if (!totalNetSalesDec.isZero()) {
        const contribDec = netSalesDec
          .dividedBy(totalNetSalesDec)
          .times(100)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
        contributionPercentage = contribDec.toNumber();
        contributionPercentageFormatted = `${contribDec.toFixed(2)}%`;
      }

      const demandCategory = calculateDemandCategory(
        agg.unitsSold,
        totalUnitsSold,
      );

      return {
        productId: agg.productId,
        sku: agg.sku,
        name: agg.name,
        productName: agg.productName,
        unitsSold: agg.unitsSold,
        netQuantity: agg.netQuantity,
        netSales: netSalesDec.toFixed(2),
        revenueGenerated: netSalesDec.toNumber(),
        currentStock: agg.currentStock,
        volumeShare,
        volumeShareFormatted,
        contributionPercentage,
        contributionPercentageFormatted,
        demandCategory,
      };
    });

    const summary: TopProductsSummaryDto = {
      totalUnitsSold,
      totalNetSales: totalNetSalesDec.toFixed(2),
      totalNetSalesNumber: totalNetSalesDec.toNumber(),
      productsCount: products.length,
    };

    return {
      period,
      summary,
      products,
      isPeriodEmpty,
    };
  }

  /**
   * Facilita la conversión al contrato simplificado `TopProductItemDto[]` requerido por /dashboard/overview.
   */
  public toTopProductItemDtos(
    response: TopProductsResponseDto,
  ): TopProductItemDto[] {
    return response.products.map((item) => ({
      productId: item.productId,
      productName: item.productName,
      sku: item.sku,
      unitsSold: item.unitsSold,
      demand: item.demandCategory ?? DemandCategory.LOW,
      revenueGenerated: item.revenueGenerated,
      currentStock: item.currentStock,
    }));
  }
}
