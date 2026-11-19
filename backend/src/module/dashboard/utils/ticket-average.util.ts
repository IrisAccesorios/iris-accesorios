import Decimal from 'decimal.js';
import { TicketAverageDto } from '../dto/dashboard-response.dto';
import { toSafeDecimal } from './metric-calculator.util';

/**
 * Parámetros de entrada para el cálculo cuantitativo del ticket promedio.
 */
export interface MetricRevenueSalesInput {
  readonly revenue: number | string | Decimal | null | undefined;
  readonly salesCount: number | string | Decimal | null | undefined;
}

/**
 * Opciones para la escala y formato del ticket promedio.
 */
export interface TicketAverageCalculationOptions {
  readonly scale?: number;
  readonly percentageScale?: number;
}

/**
 * Calcula el ticket promedio (totalRevenue / salesCount) con prevención estricta
 * de división por cero y serialización uniforme en cadenas de texto JSON.
 *
 * REGLAS FINANCIERAS Y CONTABLES (US-51 / ADR-008):
 * 1. Fórmula canónica: ticketAverage = totalRevenue / salesCount.
 * 2. Manejo de Denominador Cero:
 *    - Si salesCount === 0: el servicio no intenta dividir ni retorna NaN o Infinity.
 *    - Retorna estrictamente currentValue: null acompañado de reason: 'NO_COMPLETED_SALES'.
 * 3. Precisión Numérica y Serialización:
 *    - Utiliza Decimal.js con ROUND_HALF_UP para erradicar pérdidas de precisión IEEE 754.
 *    - Serializa tanto el valor actual como el anterior en formato string de escala fija (ej. "45.50").
 *    - Determina de forma determinista la variación porcentual (changePercentage) y la tendencia (trend).
 */
export function calculateTicketAverage(
  current: MetricRevenueSalesInput,
  previous?: MetricRevenueSalesInput | null,
  options: TicketAverageCalculationOptions = {},
): TicketAverageDto {
  const scale = options.scale ?? 2;
  const percentageScale = options.percentageScale ?? 2;

  const currentCountDec = toSafeDecimal(current.salesCount) ?? new Decimal(0);
  const currentRevenueDec = toSafeDecimal(current.revenue) ?? new Decimal(0);

  // 1. Evaluación del Período Anterior
  let previousValueStr: string | null = null;
  let prevAverageDec: Decimal | null = null;

  if (previous) {
    const prevCountDec = toSafeDecimal(previous.salesCount) ?? new Decimal(0);
    const prevRevenueDec = toSafeDecimal(previous.revenue) ?? new Decimal(0);

    if (prevCountDec.greaterThan(0)) {
      prevAverageDec = prevRevenueDec
        .dividedBy(prevCountDec)
        .toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
      previousValueStr = prevAverageDec.toFixed(scale);
    }
  }

  // 2. Denominador Cero en Período Actual: salesCount === 0
  if (currentCountDec.isZero() || currentCountDec.isNegative()) {
    const hasPreviousSales = prevAverageDec !== null;

    return Object.freeze({
      currentValue: null,
      previousValue: previousValueStr,
      absoluteChange: null,
      changePercentage: null,
      trend: hasPreviousSales ? 'DOWN' : 'N_A',
      formattedChange: 'N_A',
      isAvailable: false,
      reason: 'NO_COMPLETED_SALES',
    });
  }

  // 3. Período Actual con Ventas Concretadas (salesCount > 0)
  const currentAverageDec = currentRevenueDec
    .dividedBy(currentCountDec)
    .toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
  const currentValueStr = currentAverageDec.toFixed(scale);

  // 4. Caso sin historia previa o con historia en cero
  if (!prevAverageDec) {
    return Object.freeze({
      currentValue: currentValueStr,
      previousValue: previousValueStr,
      absoluteChange: null,
      changePercentage: null,
      trend: 'N_A',
      formattedChange: 'N_A',
      isAvailable: true,
      reason: previous ? 'ZERO_PREVIOUS_VALUE' : null,
    });
  }

  // 5. Comparación Estándar entre Dos Períodos con Datos Válidos
  const diffDec = currentAverageDec.minus(prevAverageDec);
  const absoluteChange = diffDec
    .toDecimalPlaces(scale, Decimal.ROUND_HALF_UP)
    .toNumber();

  const percentageDec = diffDec
    .dividedBy(prevAverageDec.abs())
    .times(100)
    .toDecimalPlaces(percentageScale, Decimal.ROUND_HALF_UP);
  const changePercentage = percentageDec.toNumber();

  let trend: 'UP' | 'DOWN' | 'FLAT' | 'N_A' = 'FLAT';
  let formattedChange = '0.00%';

  if (diffDec.greaterThan(0)) {
    trend = 'UP';
    formattedChange = `+${percentageDec.toFixed(percentageScale)}%`;
  } else if (diffDec.lessThan(0)) {
    trend = 'DOWN';
    formattedChange = `${percentageDec.toFixed(percentageScale)}%`;
  } else {
    trend = 'FLAT';
    formattedChange = `${(0).toFixed(percentageScale)}%`;
  }

  return Object.freeze({
    currentValue: currentValueStr,
    previousValue: previousValueStr,
    absoluteChange,
    changePercentage,
    trend,
    formattedChange,
    isAvailable: true,
    reason: null,
  });
}
