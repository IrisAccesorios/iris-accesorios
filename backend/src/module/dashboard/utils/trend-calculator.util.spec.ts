import { ComparisonType, DashboardPeriodEnum } from '../enums/dashboard.enums';
import {
  buildDynamicComparisonLabel,
  evaluateTrend,
} from './trend-calculator.util';

describe('TrendCalculatorUtil - Evaluador de Tendencias y Contratos de Datos UI/UX', () => {
  // =========================================================================
  // 1. EVALUACIÓN DE TENDENCIAS BÁSICAS (UP, DOWN, FLAT, N_A)
  // =========================================================================
  describe('1. Evaluación de Tendencias Semánticas Estándar', () => {
    it('debe etiquetar como UP cuando la variación es estrictamente positiva (> 0)', () => {
      // current: 24580.50, previous: 21300.00 -> +15.40%
      const result = evaluateTrend(24580.5, 21300.0);

      expect(result.trend).toBe('UP');
      expect(result.absoluteChange).toBe(3280.5);
      expect(result.percentageChange).toBe(15.4);
      expect(result.formattedChange).toBe('+15.40%');
      expect(result.badgeVariant).toBe('success');
      expect(result.isAvailable).toBe(true);
      expect(result.reason).toBeNull();
    });

    it('debe etiquetar como DOWN cuando la variación es estrictamente negativa (< 0)', () => {
      // current: 18000.00, previous: 20000.00 -> -10.00%
      const result = evaluateTrend(18000.0, 20000.0);

      expect(result.trend).toBe('DOWN');
      expect(result.absoluteChange).toBe(-2000.0);
      expect(result.percentageChange).toBe(-10.0);
      expect(result.formattedChange).toBe('-10.00%');
      expect(result.badgeVariant).toBe('danger');
      expect(result.isAvailable).toBe(true);
    });

    it('debe etiquetar como FLAT cuando la variación es exactamente igual a cero (=== 0)', () => {
      // current: 5000.00, previous: 5000.00 -> 0.00%
      const result = evaluateTrend(5000.0, 5000.0);

      expect(result.trend).toBe('FLAT');
      expect(result.absoluteChange).toBe(0);
      expect(result.percentageChange).toBe(0);
      expect(result.formattedChange).toBe('0.00%');
      expect(result.badgeVariant).toBe('neutral');
    });

    it('debe etiquetar como N_A cuando previousValue es igual a cero (0)', () => {
      // previousValue === 0 -> división por cero prevenida
      const result = evaluateTrend(1200.0, 0);

      expect(result.trend).toBe('N_A');
      expect(result.percentageChange).toBeNull();
      expect(result.formattedChange).toBe('N_A');
      expect(result.badgeVariant).toBe('muted');
      expect(result.absoluteChange).toBe(1200.0);
      expect(result.reason).toBe('ZERO_PREVIOUS_VALUE');
    });

    it('debe etiquetar como FLAT cuando ambos períodos son cero (0 vs 0)', () => {
      const result = evaluateTrend(0, 0);

      expect(result.trend).toBe('FLAT');
      expect(result.percentageChange).toBe(0);
      expect(result.formattedChange).toBe('0.00%');
      expect(result.badgeVariant).toBe('neutral');
      expect(result.absoluteChange).toBe(0);
      expect(result.reason).toBe('NO_ACTIVITY_BOTH_PERIODS');
    });

    it('debe etiquetar como N_A cuando no hay datos previos (null o undefined)', () => {
      const resultNull = evaluateTrend(1500.0, null);

      expect(resultNull.trend).toBe('N_A');
      expect(resultNull.isAvailable).toBe(false);
      expect(resultNull.percentageChange).toBeNull();
      expect(resultNull.formattedChange).toBe('N_A');
      expect(resultNull.reason).toBe('INSUFFICIENT_HISTORICAL_DATA');
    });
  });

  // =========================================================================
  // 2. ESCENARIOS FINANCIEROS COMPLEJOS: INGRESOS NETOS NEGATIVOS (DEVOLUCIONES)
  // =========================================================================
  describe('2. Ingresos Netos Negativos por Devoluciones y Reversos', () => {
    it('debe interpretar correctamente DOWN cuando el período actual cae a saldo negativo por devoluciones', () => {
      // previous: $100.00 (ganancia) -> current: -$50.00 (devoluciones superaron ventas)
      // diff: -50 - 100 = -150
      // percentage: -150 / |100| * 100 = -150.00%
      const result = evaluateTrend(-50.0, 100.0);

      expect(result.trend).toBe('DOWN');
      expect(result.absoluteChange).toBe(-150.0);
      expect(result.percentageChange).toBe(-150.0);
      expect(result.formattedChange).toBe('-150.00%');
      expect(result.badgeVariant).toBe('danger');
    });

    it('debe interpretar correctamente UP cuando la pérdida previa se reduce algebraicamente', () => {
      // previous: -$100.00 (pérdida neta) -> current: -$30.00 (menor pérdida, mejora de $70)
      // diff: -30 - (-100) = +70
      // percentage: +70 / |-100| * 100 = +70.00%
      const result = evaluateTrend(-30.0, -100.0);

      expect(result.trend).toBe('UP');
      expect(result.absoluteChange).toBe(70.0);
      expect(result.percentageChange).toBe(70.0);
      expect(result.formattedChange).toBe('+70.00%');
      expect(result.badgeVariant).toBe('success');
    });

    it('debe interpretar correctamente DOWN cuando la pérdida neta se agrava', () => {
      // previous: -$50.00 -> current: -$100.00
      // diff: -100 - (-50) = -50
      // percentage: -50 / |-50| * 100 = -100.00%
      const result = evaluateTrend(-100.0, -50.0);

      expect(result.trend).toBe('DOWN');
      expect(result.absoluteChange).toBe(-50.0);
      expect(result.percentageChange).toBe(-100.0);
      expect(result.formattedChange).toBe('-100.00%');
      expect(result.badgeVariant).toBe('danger');
    });

    it('debe interpretar correctamente UP cuando se pasa de pérdida neta a beneficio neto positivo', () => {
      // previous: -$50.00 -> current: +$100.00
      // diff: 100 - (-50) = +150
      // percentage: +150 / |-50| * 100 = +300.00%
      const result = evaluateTrend(100.0, -50.0);

      expect(result.trend).toBe('UP');
      expect(result.absoluteChange).toBe(150.0);
      expect(result.percentageChange).toBe(300.0);
      expect(result.formattedChange).toBe('+300.00%');
      expect(result.badgeVariant).toBe('success');
    });

    it('debe interpretar FLAT cuando ambos períodos tienen el mismo saldo negativo idéntico', () => {
      // previous: -$50.00 -> current: -$50.00
      const result = evaluateTrend(-50.0, -50.0);

      expect(result.trend).toBe('FLAT');
      expect(result.absoluteChange).toBe(0);
      expect(result.percentageChange).toBe(0);
      expect(result.formattedChange).toBe('0.00%');
      expect(result.badgeVariant).toBe('neutral');
    });
  });

  // =========================================================================
  // 3. ESTRUCTURA Y ETIQUETAS DINÁMICAS SIN HARDCODES (COMPARISON LABELS)
  // =========================================================================
  describe('3. Generación Dinámica de Etiquetas de Comparación', () => {
    it('debe generar etiqueta dinámica para TODAY haciendo referencia al día anterior real', () => {
      const labels = buildDynamicComparisonLabel({
        period: DashboardPeriodEnum.TODAY,
        mode: ComparisonType.PREVIOUS_PERIOD,
        localStartDate: '2026-10-11',
        localEndDate: '2026-10-11',
      });

      expect(labels.label).toBe('vs. día anterior (11 de octubre de 2026)');
      expect(labels.shortLabel).toBe('vs. ayer');
    });

    it('debe generar etiqueta dinámica para WEEK con el rango de fechas ISO de la semana previa', () => {
      const labels = buildDynamicComparisonLabel({
        period: DashboardPeriodEnum.WEEK,
        mode: ComparisonType.PREVIOUS_PERIOD,
        localStartDate: '2026-10-05',
        localEndDate: '2026-10-11',
      });

      expect(labels.label).toBe(
        'vs. semana anterior (2026-10-05 al 2026-10-11)',
      );
      expect(labels.shortLabel).toBe('vs. sem. anterior');
    });

    it('debe generar etiqueta dinámica para MONTH en vista completa con nombre del mes en español', () => {
      const labels = buildDynamicComparisonLabel({
        period: DashboardPeriodEnum.MONTH,
        mode: ComparisonType.PREVIOUS_PERIOD,
        localStartDate: '2026-09-01',
        localEndDate: '2026-09-30',
      });

      expect(labels.label).toBe('vs. mes anterior (septiembre 2026)');
      expect(labels.shortLabel).toBe('vs. sep.');
    });

    it('debe generar etiqueta dinámica para MONTH en avance parcial LIKE_FOR_LIKE (MTD en curso)', () => {
      const labels = buildDynamicComparisonLabel({
        period: DashboardPeriodEnum.MONTH,
        mode: ComparisonType.LIKE_FOR_LIKE,
        localStartDate: '2026-09-01',
        localEndDate: '2026-09-12',
      });

      expect(labels.label).toBe(
        'vs. período equivalente del mes anterior (2026-09-01 al 2026-09-12)',
      );
      expect(labels.shortLabel).toBe('vs. mes ant. (equiv.)');
    });

    it('debe generar etiqueta dinámica para YEAR indicando el año anterior calendario', () => {
      const labels = buildDynamicComparisonLabel({
        period: DashboardPeriodEnum.YEAR,
        mode: ComparisonType.PREVIOUS_PERIOD,
        localStartDate: '2025-01-01',
        localEndDate: '2025-12-31',
      });

      expect(labels.label).toBe('vs. año anterior (2025)');
      expect(labels.shortLabel).toBe('vs. 2025');
    });

    it('debe generar etiqueta dinámica para CUSTOM reflejando el intervalo contiguo', () => {
      const labels = buildDynamicComparisonLabel({
        period: DashboardPeriodEnum.CUSTOM,
        mode: ComparisonType.LIKE_FOR_LIKE,
        localStartDate: '2026-10-07',
        localEndDate: '2026-10-09',
      });

      expect(labels.label).toBe(
        'vs. período anterior contiguo (2026-10-07 al 2026-10-09)',
      );
      expect(labels.shortLabel).toBe('vs. 07/10-09/10');
    });

    it('debe manejar modalidad NONE retornando etiqueta sin comparación activa', () => {
      const labels = buildDynamicComparisonLabel({
        period: DashboardPeriodEnum.MONTH,
        mode: ComparisonType.NONE,
      });

      expect(labels.label).toBe('Sin comparación activa');
      expect(labels.shortLabel).toBe('Sin comp.');
    });
  });

  // =========================================================================
  // 4. INMUTABILIDAD DEL RESULTADO
  // =========================================================================
  describe('4. Inmutabilidad en Tiempo de Ejecución', () => {
    it('debe congelar el objeto retornado mediante Object.isFrozen', () => {
      const result = evaluateTrend(500, 400);
      expect(Object.isFrozen(result)).toBe(true);
    });
  });
});
