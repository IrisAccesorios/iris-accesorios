import Decimal from 'decimal.js';

/**
 * Configuración global del motor decimal financiero.
 * - precision: 28 dígitos significativos (estándar contable de alta precisión).
 * - rounding: ROUND_HALF_UP (redondeo comercial y bancario estándar: 0.5 hacia arriba).
 */
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -7,
  toExpPos: 21,
});

export type MetricTrend = 'UP' | 'DOWN' | 'NEUTRAL' | 'NEW_GROWTH' | 'UNKNOWN';

export type ComparisonStatus =
  | 'NORMAL'
  | 'ZERO_PREVIOUS_VALUE'
  | 'TOTAL_DROP'
  | 'NO_ACTIVITY_BOTH_PERIODS'
  | 'INSUFFICIENT_HISTORICAL_DATA'
  | 'INVALID_INPUT';

export type PercentageIndicator = 'N_A' | 'PERCENTAGE' | 'NEW_GROWTH';

/**
 * Opciones de parametrización para el cálculo métrico cuantitativo.
 */
export interface MetricCalculationOptions {
  /**
   * Escala o número de decimales para montos monetarios y diferencias absolutas.
   * Predeterminado: 2.
   */
  readonly currencyScale?: number;

  /**
   * Escala o número de decimales para el porcentaje de cambio.
   * Predeterminado: 2.
   */
  readonly percentageScale?: number;

  /**
   * Si es true y previousValue === 0 en un escenario sin actividad (0 vs 0),
   * retorna 0 en lugar de null según contratos que lo soliciten.
   * Predeterminado: false.
   */
  readonly treatZeroDenominatorAsZero?: boolean;
}

/**
 * Resultado integral, tipado e inmutable del cálculo de variación cuantitativa.
 */
export interface QuantitativeVariationResult {
  /** Valor del período actual convertido y redondeado */
  readonly currentValue: number | null;
  /** Valor del período anterior convertido y redondeado */
  readonly previousValue: number | null;
  /** Diferencia absoluta exacta: currentValue - previousValue */
  readonly absoluteChange: number | null;
  /** Cambio porcentual exacto: ((current - previous) / |previous|) * 100, o null si indefinido */
  readonly percentageChange: number | null;
  /** Representación formateada en cadena de texto (+15.40%, -5.25%, N_A) */
  readonly formattedPercentage: string;
  /** Indicador textual estandarizado ('N_A' | 'PERCENTAGE' | 'NEW_GROWTH') */
  readonly indicator: PercentageIndicator;
  /** Dirección o tendencia financiera ('UP' | 'DOWN' | 'NEUTRAL' | 'NEW_GROWTH' | 'UNKNOWN') */
  readonly trend: MetricTrend;
  /** Código de estado para auditoría contable */
  readonly status: ComparisonStatus;
  /** Razón explicativa en casos especiales (denominador cero, sin datos históricos) */
  readonly reason: string | null;
}

/**
 * Convierte de forma determinista y segura cualquier valor numérico, string o Decimal a una
 * instancia válida de Decimal.js sin sufrir artefactos de representación de coma flotante.
 */
export function toSafeDecimal(
  value: number | string | Decimal | null | undefined,
): Decimal | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (value instanceof Decimal) {
    return value.isNaN() ? null : value;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return null;
    }
    // Convertir a string evita la pérdida de precisión en literales flotantes
    return new Decimal(value.toString());
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    try {
      const dec = new Decimal(trimmed);
      return dec.isNaN() ? null : dec;
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Redondea un valor numérico utilizando la regla financiera ROUND_HALF_UP.
 */
export function safeRound(
  value: number | string | Decimal,
  decimalPlaces: number = 2,
): number {
  const dec = toSafeDecimal(value);
  if (!dec) return 0;
  return dec.toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * Calcula la Diferencia Absoluta entre dos montos monetarios o conteos:
 * absoluteChange = currentValue - previousValue
 *
 * Utiliza aritmética de alta precisión (Decimal.js) con redondeo ROUND_HALF_UP.
 */
export function calculateAbsoluteChange(
  currentValue: number | string | Decimal | null | undefined,
  previousValue: number | string | Decimal | null | undefined,
  scale: number = 2,
): number | null {
  const currentDec = toSafeDecimal(currentValue);
  const previousDec = toSafeDecimal(previousValue);

  if (!currentDec || !previousDec) {
    return null;
  }

  const diff = currentDec.minus(previousDec);
  return diff.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * Motor central de cálculo de variación cuantitativa entre el período actual y anterior.
 *
 * Garantiza:
 * 1. Aritmética de decimales seguros (Decimal.js) prohibiendo operaciones en floats nativos.
 * 2. Gestión estricta de división por cero cuando previousValue === 0 (retorna null y indicador N_A).
 * 3. Detección contable de casos especiales:
 *    - previous = 0, current > 0  => NEW_GROWTH, indicator N_A, percentageChange: null
 *    - previous > 0, current = 0  => TOTAL_DROP, indicator PERCENTAGE, percentageChange: -100.0%
 *    - previous = 0, current = 0  => NO_ACTIVITY_BOTH_PERIODS, indicator N_A o 0.0%, trend NEUTRAL
 *    - previous = null            => INSUFFICIENT_HISTORICAL_DATA, indicator N_A, percentageChange: null
 */
export function calculateQuantitativeVariation(
  current: number | string | Decimal | null | undefined,
  previous: number | string | Decimal | null | undefined,
  options: MetricCalculationOptions = {},
): QuantitativeVariationResult {
  const currencyScale = options.currencyScale ?? 2;
  const percentageScale = options.percentageScale ?? 2;
  const treatZeroDenominatorAsZero =
    options.treatZeroDenominatorAsZero ?? false;

  const currentDec = toSafeDecimal(current);
  const previousDec = toSafeDecimal(previous);

  // Caso 1: Datos históricos insuficientes o nulos
  if (!previousDec || !currentDec) {
    return Object.freeze({
      currentValue: currentDec
        ? currentDec
            .toDecimalPlaces(currencyScale, Decimal.ROUND_HALF_UP)
            .toNumber()
        : null,
      previousValue: previousDec
        ? previousDec
            .toDecimalPlaces(currencyScale, Decimal.ROUND_HALF_UP)
            .toNumber()
        : null,
      absoluteChange: null,
      percentageChange: null,
      formattedPercentage: 'N_A',
      indicator: 'N_A',
      trend: 'UNKNOWN',
      status: 'INSUFFICIENT_HISTORICAL_DATA',
      reason:
        'Datos históricos de comparación no provistos o no disponibles en el período anterior.',
    });
  }

  const roundedCurrent = currentDec
    .toDecimalPlaces(currencyScale, Decimal.ROUND_HALF_UP)
    .toNumber();
  const roundedPrevious = previousDec
    .toDecimalPlaces(currencyScale, Decimal.ROUND_HALF_UP)
    .toNumber();

  // Cálculo de Diferencia Absoluta: currentValue - previousValue
  const absoluteDiffDec = currentDec.minus(previousDec);
  const absoluteChange = absoluteDiffDec
    .toDecimalPlaces(currencyScale, Decimal.ROUND_HALF_UP)
    .toNumber();

  // Caso 2: Denominador Cero (previousValue === 0)
  if (previousDec.isZero()) {
    // Subcaso 2a: Ambos períodos en cero (sin actividad)
    if (currentDec.isZero()) {
      const pct = treatZeroDenominatorAsZero ? 0 : null;
      return Object.freeze({
        currentValue: roundedCurrent,
        previousValue: roundedPrevious,
        absoluteChange: 0,
        percentageChange: pct,
        formattedPercentage: treatZeroDenominatorAsZero ? '0.00%' : 'N_A',
        indicator: treatZeroDenominatorAsZero ? 'PERCENTAGE' : 'N_A',
        trend: 'NEUTRAL',
        status: 'NO_ACTIVITY_BOTH_PERIODS',
        reason:
          'No se registró actividad ni en el período anterior ni en el actual (0 vs 0).',
      });
    }

    // Subcaso 2b: Crecimiento desde cero (nuevo surgimiento de ventas)
    // El porcentaje es matemáticamente indefinido (división entre 0)
    return Object.freeze({
      currentValue: roundedCurrent,
      previousValue: roundedPrevious,
      absoluteChange,
      percentageChange: treatZeroDenominatorAsZero ? 0 : null,
      formattedPercentage: 'N_A',
      indicator: 'N_A',
      trend: currentDec.isPositive() ? 'NEW_GROWTH' : 'DOWN',
      status: 'ZERO_PREVIOUS_VALUE',
      reason:
        'El valor anterior es cero; el cambio porcentual no está definido matemáticamente (división por cero prevenida).',
    });
  }

  // Caso 3: Caída total a cero desde un valor previo positivo (current === 0, previous > 0)
  if (currentDec.isZero() && previousDec.isPositive()) {
    const totalDropDec = new Decimal(-100);
    return Object.freeze({
      currentValue: roundedCurrent,
      previousValue: roundedPrevious,
      absoluteChange,
      percentageChange: totalDropDec
        .toDecimalPlaces(percentageScale, Decimal.ROUND_HALF_UP)
        .toNumber(),
      formattedPercentage: '-100.00%',
      indicator: 'PERCENTAGE',
      trend: 'DOWN',
      status: 'TOTAL_DROP',
      reason: 'Caída total de métrica al 100% frente al período anterior.',
    });
  }

  // Caso 4: Cálculo estándar con denominador distinto de cero
  // Fórmula: ((current - previous) / |previous|) * 100
  const denominator = previousDec.abs();
  const rawPercentage = currentDec
    .minus(previousDec)
    .dividedBy(denominator)
    .times(100);

  const roundedPercentage = rawPercentage
    .toDecimalPlaces(percentageScale, Decimal.ROUND_HALF_UP)
    .toNumber();

  let trend: MetricTrend = 'NEUTRAL';
  let formattedPercentage = '0.00%';

  if (roundedPercentage > 0) {
    trend = 'UP';
    formattedPercentage = `+${roundedPercentage.toFixed(percentageScale)}%`;
  } else if (roundedPercentage < 0) {
    trend = 'DOWN';
    formattedPercentage = `${roundedPercentage.toFixed(percentageScale)}%`;
  } else {
    trend = 'NEUTRAL';
    formattedPercentage = `${(0).toFixed(percentageScale)}%`;
  }

  return Object.freeze({
    currentValue: roundedCurrent,
    previousValue: roundedPrevious,
    absoluteChange,
    percentageChange: roundedPercentage,
    formattedPercentage,
    indicator: 'PERCENTAGE',
    trend,
    status: 'NORMAL',
    reason: null,
  });
}
