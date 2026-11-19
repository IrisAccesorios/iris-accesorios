import Decimal from 'decimal.js';
import { ComparisonType, DashboardPeriodEnum } from '../enums/dashboard.enums';
import { toSafeDecimal } from './metric-calculator.util';

/**
 * Etiquetas semánticas estándar de tendencia consumibles por el frontend.
 * - UP: Crecimiento o mejora matemática estrictamente positiva (> 0).
 * - DOWN: Decremento o caída matemática estrictamente negativa (< 0).
 * - FLAT: Variación exactamente igual a cero (=== 0, sin cambios).
 * - N_A: No aplicable (denominador cero, datos previos no disponibles o insuficientes).
 */
export type SemanticTrend = 'UP' | 'DOWN' | 'FLAT' | 'N_A';

/**
 * Variantes visuales para badges/etiquetas de UI en el frontend.
 */
export type TrendBadgeVariant = 'success' | 'danger' | 'neutral' | 'muted';

/**
 * Opciones para la evaluación de tendencia.
 */
export interface TrendEvaluationOptions {
  /** Escala de redondeo para montos monetarios o absolutos (default: 2) */
  readonly currencyScale?: number;
  /** Escala de redondeo para el porcentaje de cambio (default: 2) */
  readonly percentageScale?: number;
}

/**
 * Resultado completo y tipado de la evaluación de tendencia.
 */
export interface TrendEvaluationResult {
  /** Etiqueta semántica unificada para consumo del frontend */
  readonly trend: SemanticTrend;
  /** Valor actual redondeado */
  readonly currentValue: number | null;
  /** Valor anterior redondeado */
  readonly previousValue: number | null;
  /** Diferencia absoluta exacta: currentValue - previousValue */
  readonly absoluteChange: number | null;
  /** Cambio porcentual exacto: ((current - previous) / |previous|) * 100, o null si N_A */
  readonly percentageChange: number | null;
  /** Representación textual lista para UI (ej: "+15.40%", "-5.25%", "0.00%", "N_A") */
  readonly formattedChange: string;
  /** Variante de color/estilo para badge UI ('success' | 'danger' | 'neutral' | 'muted') */
  readonly badgeVariant: TrendBadgeVariant;
  /** Indica si la métrica comparativa está disponible */
  readonly isAvailable: boolean;
  /** Causa explicativa si aplica */
  readonly reason: string | null;
}

/**
 * Parámetros para la generación dinámica de etiquetas de comparación.
 */
export interface ComparisonLabelParams {
  period?: DashboardPeriodEnum;
  mode?: ComparisonType;
  localStartDate?: string | null;
  localEndDate?: string | null;
}

/**
 * Evalúa la tendencia semántica de una métrica financiera o cuantitativa.
 *
 * Cumple con los siguientes invariantes:
 * 1. UP: (current - previous) > 0.
 * 2. DOWN: (current - previous) < 0.
 * 3. FLAT: (current - previous) === 0.
 * 4. N_A: previousValue === 0 o datos insuficientes.
 * 5. Soporte integral de ingresos netos negativos (por devoluciones o pérdidas):
 *    Divide por |previousValue| garantizando que el signo algebraico refleje con
 *    exactitud la mejora (UP) o empeoramiento (DOWN) financiero.
 */
export function evaluateTrend(
  current: number | string | Decimal | null | undefined,
  previous: number | string | Decimal | null | undefined,
  options: TrendEvaluationOptions = {},
): TrendEvaluationResult {
  const currencyScale = options.currencyScale ?? 2;
  const percentageScale = options.percentageScale ?? 2;

  const currentDec = toSafeDecimal(current);
  const previousDec = toSafeDecimal(previous);

  // Caso 1: Datos no provistos o incompletos
  if (!currentDec || !previousDec) {
    return Object.freeze({
      trend: 'N_A',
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
      formattedChange: 'N_A',
      badgeVariant: 'muted',
      isAvailable: false,
      reason: 'INSUFFICIENT_HISTORICAL_DATA',
    });
  }

  const roundedCurrent = currentDec
    .toDecimalPlaces(currencyScale, Decimal.ROUND_HALF_UP)
    .toNumber();
  const roundedPrevious = previousDec
    .toDecimalPlaces(currencyScale, Decimal.ROUND_HALF_UP)
    .toNumber();

  const diffDec = currentDec.minus(previousDec);
  const absoluteChange = diffDec
    .toDecimalPlaces(currencyScale, Decimal.ROUND_HALF_UP)
    .toNumber();

  // Caso 2: Denominador Cero (previousValue === 0)
  if (previousDec.isZero()) {
    if (currentDec.isZero()) {
      return Object.freeze({
        trend: 'FLAT',
        currentValue: 0,
        previousValue: 0,
        absoluteChange: 0,
        percentageChange: 0,
        formattedChange: '0.00%',
        badgeVariant: 'neutral',
        isAvailable: true,
        reason: 'NO_ACTIVITY_BOTH_PERIODS',
      });
    }

    return Object.freeze({
      trend: 'N_A',
      currentValue: roundedCurrent,
      previousValue: roundedPrevious,
      absoluteChange,
      percentageChange: null,
      formattedChange: 'N_A',
      badgeVariant: 'muted',
      isAvailable: true,
      reason: 'ZERO_PREVIOUS_VALUE',
    });
  }

  // Caso 3: Cálculo con denominador distinto de cero (incluye ingresos negativos)
  // Fórmula financiera: ((current - previous) / |previous|) * 100
  const denominator = previousDec.abs();
  const rawPercentageDec = diffDec.dividedBy(denominator).times(100);
  const percentageChange = rawPercentageDec
    .toDecimalPlaces(percentageScale, Decimal.ROUND_HALF_UP)
    .toNumber();

  let trend: SemanticTrend = 'FLAT';
  let badgeVariant: TrendBadgeVariant = 'neutral';
  let formattedChange = '0.00%';

  if (diffDec.greaterThan(0)) {
    trend = 'UP';
    badgeVariant = 'success';
    formattedChange = `+${percentageChange.toFixed(percentageScale)}%`;
  } else if (diffDec.lessThan(0)) {
    trend = 'DOWN';
    badgeVariant = 'danger';
    formattedChange = `${percentageChange.toFixed(percentageScale)}%`;
  } else {
    trend = 'FLAT';
    badgeVariant = 'neutral';
    formattedChange = `${(0).toFixed(percentageScale)}%`;
  }

  return Object.freeze({
    trend,
    currentValue: roundedCurrent,
    previousValue: roundedPrevious,
    absoluteChange,
    percentageChange,
    formattedChange,
    badgeVariant,
    isAvailable: true,
    reason: null,
  });
}

/**
 * Nombres de los meses en español para formulación de etiquetas dinámicas legibles.
 */
const MONTH_NAMES_ES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/**
 * Genera etiquetas dinámicas semánticas "vs. período anterior" sin textos hardcodeados.
 * Deriva las fechas y contexto a partir de los límites temporales reales.
 */
export function buildDynamicComparisonLabel(params: ComparisonLabelParams): {
  label: string;
  shortLabel: string;
} {
  const { period, mode, localStartDate, localEndDate } = params;

  if (mode === ComparisonType.NONE || !localStartDate) {
    return {
      label: 'Sin comparación activa',
      shortLabel: 'Sin comp.',
    };
  }

  const formatShortDate = (dateStr: string): string => {
    const [, m, d] = dateStr.split('-');
    return `${d}/${m}`;
  };

  const formatReadableDate = (dateStr: string): string => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const monthName = MONTH_NAMES_ES[m - 1] ?? '';
    return `${d} de ${monthName} de ${y}`;
  };

  switch (period) {
    case DashboardPeriodEnum.TODAY: {
      return {
        label: `vs. día anterior (${formatReadableDate(localStartDate)})`,
        shortLabel: 'vs. ayer',
      };
    }

    case DashboardPeriodEnum.WEEK: {
      const range = localEndDate
        ? `${localStartDate} al ${localEndDate}`
        : localStartDate;
      return {
        label: `vs. semana anterior (${range})`,
        shortLabel: 'vs. sem. anterior',
      };
    }

    case DashboardPeriodEnum.MONTH: {
      const [y, m] = localStartDate.split('-').map(Number);
      const monthName = MONTH_NAMES_ES[m - 1] ?? '';

      if (mode === ComparisonType.LIKE_FOR_LIKE && localEndDate) {
        const [, , endD] = localEndDate.split('-').map(Number);
        // Si no es el mes completo (MTD en curso)
        if (endD < 28) {
          return {
            label: `vs. período equivalente del mes anterior (${localStartDate} al ${localEndDate})`,
            shortLabel: 'vs. mes ant. (equiv.)',
          };
        }
      }

      return {
        label: `vs. mes anterior (${monthName} ${y})`,
        shortLabel: `vs. ${monthName.slice(0, 3)}.`,
      };
    }

    case DashboardPeriodEnum.YEAR: {
      const [y] = localStartDate.split('-');
      if (mode === ComparisonType.LIKE_FOR_LIKE && localEndDate) {
        const [, endM, endD] = localEndDate.split('-').map(Number);
        if (endM < 12 || endD < 31) {
          return {
            label: `vs. período equivalente del año anterior (${localStartDate} al ${localEndDate})`,
            shortLabel: `vs. ${y} (equiv.)`,
          };
        }
      }

      return {
        label: `vs. año anterior (${y})`,
        shortLabel: `vs. ${y}`,
      };
    }

    case DashboardPeriodEnum.CUSTOM: {
      const range = localEndDate
        ? `${localStartDate} al ${localEndDate}`
        : localStartDate;
      return {
        label: `vs. período anterior contiguo (${range})`,
        shortLabel: localEndDate
          ? `vs. ${formatShortDate(localStartDate)}-${formatShortDate(localEndDate)}`
          : 'vs. per. anterior',
      };
    }

    default: {
      const range = localEndDate
        ? `${localStartDate} al ${localEndDate}`
        : localStartDate;
      return {
        label: `vs. período anterior (${range})`,
        shortLabel: 'vs. anterior',
      };
    }
  }
}
