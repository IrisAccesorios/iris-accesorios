import { BadRequestException } from '@nestjs/common';
import Decimal from 'decimal.js';
import { DashboardGranularity } from '../enums/dashboard.enums';
import { DensifiedTimeSeriesPoint } from '../utils/series-densification.util';

/**
 * Límites máximos de puntos temporales permitidos por consulta (Anti-DoS y Control de Payload).
 */
export const MAX_TIME_SERIES_POINTS_LIMIT: Readonly<
  Record<DashboardGranularity, number>
> = Object.freeze({
  [DashboardGranularity.HOUR]: 24, // 24 horas para TODAY o rangos intradía
  [DashboardGranularity.DAY]: 366, // 366 días (máximo 1 año bisiesto)
  [DashboardGranularity.WEEK]: 53, // 53 semanas (máximo 1 año)
  [DashboardGranularity.MONTH]: 12, // 12 meses
});

/**
 * Tolerancia contable máxima admisible para discrepancias por redondeo en validación cruzada.
 * Siendo 0.01 USD (1 centavo).
 */
export const FINANCIAL_RECONCILIATION_TOLERANCE = 0.01;

/**
 * Punto de serie temporal con serialización monetaria de alta fidelidad.
 */
export interface SerializedTimeSeriesPoint {
  index: number;
  bucket: string;
  label: string;
  startUtc: string;
  endUtcExclusive: string;
  isPartial: boolean;
  daysCount: number;
  /** Ingreso como número flotante de 2 decimales para compatibilidad con librerías de gráficos */
  revenue: number;
  /** Ingreso serializado en string exacto de alta precisión monetaria (ej. "150.00") */
  formattedRevenue: string;
  salesCount: number;
  averageTicket: number | null;
  /** Ticket promedio serializado en string exacto (ej. "75.00" o null si salesCount = 0) */
  formattedAverageTicket: string | null;
}

export interface CrossValidationReport {
  isBalanced: boolean;
  seriesTotalRevenue: string;
  summaryNetRevenue: string;
  absoluteDiscrepancy: string;
  pointsCount: number;
  toleranceApplied: number;
}

/**
 * Serializa y redondea un valor monetario utilizando Decimal.js con redondeo ROUND_HALF_UP.
 */
export function formatFinancialDecimal(
  amount: number | string | Decimal | null | undefined,
  scale = 2,
): string {
  if (amount === null || amount === undefined) {
    return (0).toFixed(scale);
  }
  const dec = amount instanceof Decimal ? amount : new Decimal(String(amount));
  return dec.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP).toFixed(scale);
}

/**
 * Serializa y valida los límites de seguridad de un arreglo de puntos de series temporales.
 */
export function serializeAndValidateTimeSeriesPoints(
  points: DensifiedTimeSeriesPoint[],
  granularity: DashboardGranularity,
): SerializedTimeSeriesPoint[] {
  const maxAllowed = MAX_TIME_SERIES_POINTS_LIMIT[granularity] ?? 366;

  if (points.length > maxAllowed) {
    throw new BadRequestException(
      `Exceso de puntos en serie temporal para granularidad '${granularity}': se generaron ${points.length} puntos, superando el tope de seguridad de ${maxAllowed} puntos (Anti-DoS).`,
    );
  }

  return points.map((p) => {
    const revDec = new Decimal(p.revenue);
    const formattedRevenue = revDec
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toFixed(2);

    let formattedAverageTicket: string | null = null;
    let avgTicketNumber: number | null = null;

    if (p.salesCount > 0) {
      const avgDec = revDec.dividedBy(p.salesCount);
      formattedAverageTicket = avgDec
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toFixed(2);
      avgTicketNumber = avgDec
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toNumber();
    }

    return {
      index: p.index,
      bucket: p.bucket,
      label: p.label,
      startUtc: p.startUtc,
      endUtcExclusive: p.endUtcExclusive,
      isPartial: p.isPartial,
      daysCount: p.daysCount,
      revenue: revDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      formattedRevenue,
      salesCount: p.salesCount,
      averageTicket: avgTicketNumber,
      formattedAverageTicket,
    };
  });
}

/**
 * Valida de forma cruzada que la suma de ingresos de todos los puntos de la serie temporal
 * cuadre con exactitud matemática contra el resumen de ingresos netos del Dashboard (Summary).
 */
export function validateCrossReconciliation(
  seriesPoints: Array<{ revenue: number | string }>,
  summaryNetRevenue: number | string | Decimal,
  options: { throwOnMismatch?: boolean; tolerance?: number } = {},
): CrossValidationReport {
  const tolerance = options.tolerance ?? FINANCIAL_RECONCILIATION_TOLERANCE;
  const throwOnMismatch = options.throwOnMismatch ?? true;

  let seriesSumDec = new Decimal(0);
  for (const pt of seriesPoints) {
    seriesSumDec = seriesSumDec.plus(new Decimal(String(pt.revenue)));
  }

  const summaryDec =
    summaryNetRevenue instanceof Decimal
      ? summaryNetRevenue
      : new Decimal(String(summaryNetRevenue));

  const discrepancyDec = seriesSumDec.minus(summaryDec).abs();
  const isBalanced = discrepancyDec.lessThanOrEqualTo(tolerance);

  const report: CrossValidationReport = {
    isBalanced,
    seriesTotalRevenue: seriesSumDec
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toFixed(2),
    summaryNetRevenue: summaryDec
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toFixed(2),
    absoluteDiscrepancy: discrepancyDec
      .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
      .toFixed(4),
    pointsCount: seriesPoints.length,
    toleranceApplied: tolerance,
  };

  if (!isBalanced && throwOnMismatch) {
    throw new BadRequestException(
      `Discrepancia contable en validación cruzada: La suma de la serie temporal ($${report.seriesTotalRevenue}) no cuadra con el resumen de ingresos netos ($${report.summaryNetRevenue}). Diferencia: $${report.absoluteDiscrepancy} USD (Tolerancia máxima: $${tolerance} USD).`,
    );
  }

  return report;
}
