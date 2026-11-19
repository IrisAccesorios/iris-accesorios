import { Injectable, Logger } from '@nestjs/common';
import Decimal from 'decimal.js';
import {
  SalesChannelsRepository,
  SalesChannelsQueryOptions,
  ConsolidatedSalesChannelsResult,
  ChannelPerformanceAggregate,
} from '../repositories/sales-channels.repository';
import {
  SalesChannelsResponseDto,
  SalesChannelItemDto,
  SalesChannelsPeriodDto,
  SalesChannelsSummaryDto,
} from '../dto/sales-channels-response.dto';
import { SalesChannelsDto } from '../dto/dashboard-response.dto';
import { SalesChannelType } from '../interfaces/sales-fact.interface';

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -7,
  toExpPos: 21,
});

/**
 * Parámetros de ejecución para el servicio de transformación de canales.
 */
export interface GetSalesChannelsServiceOptions {
  readonly startUtc: Date;
  readonly endUtcExclusive: Date;
  readonly branchId?: string | null;
  readonly timezone?: string;
  readonly baseCurrency?: string;
}

/**
 * Servicio de Dominio para la agregación, transformación y gobernanza de Canales de Venta.
 *
 * RESPONSABILIDADES:
 * 1. Transformación canónica al DTO oficial `SalesChannelsResponseDto`.
 * 2. Cálculo de participación porcentual (`share`) con blindaje contra división por cero.
 * 3. Cálculo de la tasa de cobertura de datos identificados (`coverageRatio`).
 * 4. Relleno consistente de canales vacíos con `0.00`, `0` y `share: 0`.
 * 5. Serialización con precisión fija como cadenas de texto para evitar errores de coma flotante.
 */
@Injectable()
export class SalesChannelsService {
  private readonly logger = new Logger(SalesChannelsService.name);

  public static readonly DEFAULT_TIMEZONE = 'America/El_Salvador';
  public static readonly DEFAULT_CURRENCY = 'USD';

  constructor(
    private readonly salesChannelsRepository: SalesChannelsRepository,
  ) {}

  /**
   * Obtiene y transforma las métricas de distribución de canales de venta para la API.
   */
  public async getSalesChannelsMetrics(
    options: GetSalesChannelsServiceOptions,
  ): Promise<SalesChannelsResponseDto> {
    const timezone = options.timezone ?? SalesChannelsService.DEFAULT_TIMEZONE;
    const baseCurrency =
      options.baseCurrency ?? SalesChannelsService.DEFAULT_CURRENCY;

    const repositoryOptions: SalesChannelsQueryOptions = {
      startUtc: options.startUtc,
      endUtcExclusive: options.endUtcExclusive,
      branchId: options.branchId ?? null,
      baseCurrency,
    };

    const consolidated =
      await this.salesChannelsRepository.getSalesChannelsConsolidated(
        repositoryOptions,
      );

    const periodDto: SalesChannelsPeriodDto = {
      startDate: options.startUtc.toISOString(),
      endDate: options.endUtcExclusive.toISOString(),
      timezone,
      branchId: options.branchId ?? null,
    };

    return this.transformToResponseDto(consolidated, periodDto);
  }

  /**
   * Transforma el resultado consolidado del repositorio al contrato de salida oficial `SalesChannelsResponseDto`.
   */
  public transformToResponseDto(
    consolidated: ConsolidatedSalesChannelsResult,
    period: SalesChannelsPeriodDto,
  ): SalesChannelsResponseDto {
    const totalNetDec = Decimal.max(
      0,
      new Decimal(consolidated.totalNetRevenue),
    );
    const totalGrossDec = Decimal.max(
      0,
      new Decimal(consolidated.totalGrossRevenue),
    );
    const totalRefundsDec = Decimal.max(
      0,
      new Decimal(consolidated.totalRefunds),
    );

    const totalSalesCount = consolidated.totalTransactionsCount;
    const isPeriodEmpty = consolidated.isPeriodEmpty;

    // 1. Control del denominador cero para el cálculo de participación (share)
    const computeShare = (
      channelNetRevenue: string,
    ): { share: number | null; shareFormatted: string } => {
      const netDec = Decimal.max(0, new Decimal(channelNetRevenue));

      if (totalNetDec.isZero() || isPeriodEmpty) {
        return {
          share: 0,
          shareFormatted: '0.00%',
        };
      }

      const shareDec = netDec
        .dividedBy(totalNetDec)
        .times(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

      return {
        share: shareDec.toNumber(),
        shareFormatted: `${shareDec.toFixed(2)}%`,
      };
    };

    // 2. Mapeo de ítems de canal con relleno de canales vacíos
    const buildChannelItem = (
      channel: SalesChannelType,
      channelName: string,
      aggregate: ChannelPerformanceAggregate,
    ): SalesChannelItemDto => {
      const { share, shareFormatted } = computeShare(aggregate.netRevenue);
      const revenueDec = new Decimal(aggregate.netRevenue);

      return {
        channel,
        channelName,
        revenue: revenueDec.toFixed(2),
        revenueNumber: revenueDec.toNumber(),
        grossRevenue: new Decimal(aggregate.grossRevenue).toFixed(2),
        refunds: new Decimal(aggregate.refunds).toFixed(2),
        salesCount: aggregate.salesCount,
        refundsCount: aggregate.refundsCount,
        share,
        shareFormatted,
        productRevenue: new Decimal(aggregate.productRevenue).toFixed(2),
        serviceRevenue: new Decimal(aggregate.serviceRevenue).toFixed(2),
        physicalUnits: aggregate.physicalUnitsCount,
        serviceUnits: aggregate.serviceUnitsCount,
      };
    };

    const physicalItem = buildChannelItem(
      SalesChannelType.PHYSICAL,
      'Ventas Físicas (POS)',
      consolidated.pos,
    );

    const onlineItem = buildChannelItem(
      SalesChannelType.ONLINE,
      'E-commerce (Online)',
      consolidated.online,
    );

    const unknownItem = buildChannelItem(
      SalesChannelType.UNKNOWN,
      'Canal No Identificado (Legacy/Unknown)',
      consolidated.unknown,
    );

    // 3. Cálculo de la Tasa de Cobertura de Datos Identificados (Coverage Ratio)
    // Cobertura = (Ventas con canal identificado: PHYSICAL + ONLINE) / (Total de ventas incluyendo UNKNOWN)
    const identifiedSalesCount =
      physicalItem.salesCount + onlineItem.salesCount;
    const unidentifiedSalesCount = unknownItem.salesCount;

    const identifiedRevenueDec = new Decimal(physicalItem.revenue).plus(
      new Decimal(onlineItem.revenue),
    );
    const unidentifiedRevenueDec = new Decimal(unknownItem.revenue);

    let coverageRatio: number | null = null;
    let coverageRatioFormatted = '0.00%';

    if (totalSalesCount > 0) {
      const coverageDec = new Decimal(identifiedSalesCount)
        .dividedBy(totalSalesCount)
        .times(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

      coverageRatio = coverageDec.toNumber();
      coverageRatioFormatted = `${coverageDec.toFixed(2)}%`;
    } else if (isPeriodEmpty) {
      // Período totalmente vacío: cobertura sin denominador
      coverageRatio = null;
      coverageRatioFormatted = '0.00%';
    }

    // 4. Resumen consolidado global
    const summaryDto: SalesChannelsSummaryDto = {
      totalRevenue: totalNetDec.toFixed(2),
      totalRevenueNumber: totalNetDec.toNumber(),
      totalGrossRevenue: totalGrossDec.toFixed(2),
      totalRefunds: totalRefundsDec.toFixed(2),
      totalSalesCount,
      totalRefundsCount:
        consolidated.online.refundsCount +
        consolidated.pos.refundsCount +
        consolidated.unknown.refundsCount,
    };

    // Estructura oficial del arreglo channels[]: PHYSICAL, ONLINE, UNKNOWN
    const channels: SalesChannelItemDto[] = [
      physicalItem,
      onlineItem,
      unknownItem,
    ];

    return {
      period,
      summary: summaryDto,
      coverageRatio,
      coverageRatioFormatted,
      identifiedSalesCount,
      unidentifiedSalesCount,
      identifiedRevenue: identifiedRevenueDec.toFixed(2),
      unidentifiedRevenue: unidentifiedRevenueDec.toFixed(2),
      channels,
      isPeriodEmpty,
      isReconciled: consolidated.isReconciled,
    };
  }

  /**
   * Facilita la conversión rápida al contrato abreviado `SalesChannelsDto` requerido por el endpoint /dashboard/overview.
   */
  public toSalesChannelsDto(
    response: SalesChannelsResponseDto,
  ): SalesChannelsDto {
    const channelMap = new Map<SalesChannelType, SalesChannelItemDto>();
    for (const ch of response.channels) {
      channelMap.set(ch.channel, ch);
    }

    const online = channelMap.get(SalesChannelType.ONLINE);
    const pos = channelMap.get(SalesChannelType.PHYSICAL);
    const unknown = channelMap.get(SalesChannelType.UNKNOWN);

    return {
      online: {
        revenue: online?.revenueNumber ?? 0.0,
        salesCount: online?.salesCount ?? 0,
        percentageOfTotal: online?.share ?? 0.0,
      },
      pos: {
        revenue: pos?.revenueNumber ?? 0.0,
        salesCount: pos?.salesCount ?? 0,
        percentageOfTotal: pos?.share ?? 0.0,
      },
      unknown: {
        revenue: unknown?.revenueNumber ?? 0.0,
        salesCount: unknown?.salesCount ?? 0,
        percentageOfTotal: unknown?.share ?? 0.0,
      },
    };
  }
}
