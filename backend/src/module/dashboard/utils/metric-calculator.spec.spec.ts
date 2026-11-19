import Decimal from 'decimal.js';
import {
  calculateAbsoluteChange,
  calculateQuantitativeVariation,
  safeRound,
  toSafeDecimal,
} from './metric-calculator.util';
import {
  evaluateTrend,
  buildDynamicComparisonLabel,
} from './trend-calculator.util';
import { ComparisonType, DashboardPeriodEnum } from '../enums/dashboard.enums';

describe('metric-calculator.spec.spec.ts - Suite Exhaustiva de Casos Límite y Comparativas Numéricas', () => {
  // =========================================================================
  // CASO A: current = 0, previous > 0 (Caída total al 100%)
  // =========================================================================
  describe('Caso A: current = 0, previous > 0 (Caída total al 100%)', () => {
    it('debe registrar exactamente -100.00% y tendencia DOWN cuando el valor actual colapsa a cero', () => {
      const current = 0;
      const previous = 15000.5;

      const metricResult = calculateQuantitativeVariation(current, previous);
      const trendResult = evaluateTrend(current, previous);

      // 1. Verificación del motor métrico de precisión
      expect(metricResult.currentValue).toBe(0);
      expect(metricResult.previousValue).toBe(15000.5);
      expect(metricResult.absoluteChange).toBe(-15000.5);
      expect(metricResult.percentageChange).toBe(-100.0);
      expect(metricResult.formattedPercentage).toBe('-100.00%');
      expect(metricResult.trend).toBe('DOWN');
      expect(metricResult.status).toBe('TOTAL_DROP');

      // 2. Verificación del contrato semántico de tendencia
      expect(trendResult.trend).toBe('DOWN');
      expect(trendResult.percentageChange).toBe(-100.0);
      expect(trendResult.formattedChange).toBe('-100.00%');
      expect(trendResult.badgeVariant).toBe('danger');
      expect(trendResult.isAvailable).toBe(true);
    });

    it('debe calcular la caída total con precisión fraccionaria exacta (ej. 24,580.50 a 0)', () => {
      const current = 0;
      const previous = 24580.5;

      const diff = calculateAbsoluteChange(current, previous);
      expect(diff).toBe(-24580.5);

      const result = evaluateTrend(current, previous);
      expect(result.percentageChange).toBe(-100.0);
      expect(result.formattedChange).toBe('-100.00%');
    });
  });

  // =========================================================================
  // CASO B: current > 0, previous = 0 (Crecimiento desde cero / N_A controlado)
  // =========================================================================
  describe('Caso B: current > 0, previous = 0 (Crecimiento desde cero, validando manejo de N_A o infinito controlado)', () => {
    it('debe retornar percentageChange: null y etiqueta N_A previniendo divisiones por cero o infinitos en el JSON', () => {
      const current = 3500.75;
      const previous = 0;

      const metricResult = calculateQuantitativeVariation(current, previous);
      const trendResult = evaluateTrend(current, previous);

      // Verificación de blindaje ante división por cero
      expect(metricResult.percentageChange).toBeNull();
      expect(metricResult.formattedPercentage).toBe('N_A');
      expect(metricResult.indicator).toBe('N_A');
      expect(metricResult.status).toBe('ZERO_PREVIOUS_VALUE');
      expect(Number.isFinite(metricResult.percentageChange as any)).toBe(false);

      // Contrato de tendencia UI
      expect(trendResult.trend).toBe('N_A');
      expect(trendResult.percentageChange).toBeNull();
      expect(trendResult.formattedChange).toBe('N_A');
      expect(trendResult.badgeVariant).toBe('muted');
      expect(trendResult.absoluteChange).toBe(3500.75);
      expect(trendResult.reason).toBe('ZERO_PREVIOUS_VALUE');
    });

    it('debe soportar la opción treatZeroDenominatorAsZero para contratos que requieran 0 numérico en vez de null', () => {
      const current = 500;
      const previous = 0;

      const metricResult = calculateQuantitativeVariation(current, previous, {
        treatZeroDenominatorAsZero: true,
      });

      expect(metricResult.percentageChange).toBe(0);
      expect(metricResult.indicator).toBe('N_A');
      expect(metricResult.status).toBe('ZERO_PREVIOUS_VALUE');
    });
  });

  // =========================================================================
  // CASO C: current < 0, previous > 0 o viceversa (Ingresos netos negativos por devoluciones)
  // =========================================================================
  describe('Caso C: Transición con ingresos netos negativos por devoluciones (current < 0 vs previous > 0 o viceversa)', () => {
    it('Caso C.1: De ingreso positivo a pérdida neta por devoluciones masivas (ej. +$100 a -$50)', () => {
      // previous: +$100.00 -> current: -$50.00
      // diff = -50 - 100 = -150
      // percentage = -150 / |100| * 100 = -150.00%
      const result = evaluateTrend(-50.0, 100.0);

      expect(result.trend).toBe('DOWN');
      expect(result.absoluteChange).toBe(-150.0);
      expect(result.percentageChange).toBe(-150.0);
      expect(result.formattedChange).toBe('-150.00%');
      expect(result.badgeVariant).toBe('danger');
    });

    it('Caso C.2: De saldo negativo a ganancia neta positiva (ej. -$50 a +$100)', () => {
      // previous: -$50.00 -> current: +$100.00
      // diff = 100 - (-50) = +150
      // percentage = +150 / |-50| * 100 = +300.00%
      const result = evaluateTrend(100.0, -50.0);

      expect(result.trend).toBe('UP');
      expect(result.absoluteChange).toBe(150.0);
      expect(result.percentageChange).toBe(300.0);
      expect(result.formattedChange).toBe('+300.00%');
      expect(result.badgeVariant).toBe('success');
    });

    it('Caso C.3: Reducción algebraica de pérdida neta entre períodos (ej. -$100 a -$30)', () => {
      // previous: -$100.00 -> current: -$30.00 (mejora de $70)
      // diff = -30 - (-100) = +70
      // percentage = +70 / |-100| * 100 = +70.00%
      const result = evaluateTrend(-30.0, -100.0);

      expect(result.trend).toBe('UP');
      expect(result.absoluteChange).toBe(70.0);
      expect(result.percentageChange).toBe(70.0);
      expect(result.formattedChange).toBe('+70.00%');
      expect(result.badgeVariant).toBe('success');
    });

    it('Caso C.4: Agravamiento de pérdida neta entre períodos (ej. -$50 a -$100)', () => {
      // previous: -$50.00 -> current: -$100.00 (empeoramiento de -$50)
      // diff = -100 - (-50) = -50
      // percentage = -50 / |-50| * 100 = -100.00%
      const result = evaluateTrend(-100.0, -50.0);

      expect(result.trend).toBe('DOWN');
      expect(result.absoluteChange).toBe(-50.0);
      expect(result.percentageChange).toBe(-100.0);
      expect(result.formattedChange).toBe('-100.00%');
      expect(result.badgeVariant).toBe('danger');
    });
  });

  // =========================================================================
  // CASO D: current = 0, previous = 0 (Sin movimiento, variación cero, tendencia FLAT)
  // =========================================================================
  describe('Caso D: current = 0, previous = 0 (Sin movimiento, variación cero, tendencia FLAT)', () => {
    it('debe registrar tendencia FLAT y variación cero cuando ambos períodos no registran actividad', () => {
      const current = 0;
      const previous = 0;

      const trendResult = evaluateTrend(current, previous);
      const metricResult = calculateQuantitativeVariation(current, previous);

      // Verificación estricta de la directriz: tendencia FLAT
      expect(trendResult.trend).toBe('FLAT');
      expect(trendResult.absoluteChange).toBe(0);
      expect(trendResult.percentageChange).toBe(0);
      expect(trendResult.formattedChange).toBe('0.00%');
      expect(trendResult.badgeVariant).toBe('neutral');
      expect(trendResult.reason).toBe('NO_ACTIVITY_BOTH_PERIODS');

      // Verificación en el motor métrico
      expect(metricResult.absoluteChange).toBe(0);
      expect(metricResult.status).toBe('NO_ACTIVITY_BOTH_PERIODS');
    });
  });

  // =========================================================================
  // CASO E: Variación de cambio porcentual igual a cero (change = 0)
  // =========================================================================
  describe('Caso E: Variación de cambio porcentual igual a cero (change = 0)', () => {
    it('debe etiquetar como FLAT y 0.00% cuando ambos montos son positivos e idénticos', () => {
      const current = 12500.8;
      const previous = 12500.8;

      const result = evaluateTrend(current, previous);

      expect(result.trend).toBe('FLAT');
      expect(result.absoluteChange).toBe(0);
      expect(result.percentageChange).toBe(0);
      expect(result.formattedChange).toBe('0.00%');
      expect(result.badgeVariant).toBe('neutral');
    });

    it('debe etiquetar como FLAT y 0.00% cuando ambos montos son negativos e idénticos', () => {
      const current = -450.25;
      const previous = -450.25;

      const result = evaluateTrend(current, previous);

      expect(result.trend).toBe('FLAT');
      expect(result.absoluteChange).toBe(0);
      expect(result.percentageChange).toBe(0);
      expect(result.formattedChange).toBe('0.00%');
      expect(result.badgeVariant).toBe('neutral');
    });

    it('debe respetar el redondeo ROUND_HALF_UP al evaluar si el cambio redondeado es cero', () => {
      // 1000.0001 vs 1000.0000 -> a 2 decimales la diferencia es 0.00
      const current = 1000.0001;
      const previous = 1000.0;

      const diff = calculateAbsoluteChange(current, previous, 2);
      expect(diff).toBe(0);
    });
  });

  // =========================================================================
  // CASO F: Comparaciones con rangos de fechas parciales o incompletos
  // =========================================================================
  describe('Caso F: Comparaciones con rangos de fechas parciales o incompletos', () => {
    it('debe retornar N_A y isAvailable: false cuando previousValue es null', () => {
      const result = evaluateTrend(4500.0, null);

      expect(result.trend).toBe('N_A');
      expect(result.currentValue).toBe(4500.0);
      expect(result.previousValue).toBeNull();
      expect(result.absoluteChange).toBeNull();
      expect(result.percentageChange).toBeNull();
      expect(result.formattedChange).toBe('N_A');
      expect(result.isAvailable).toBe(false);
      expect(result.reason).toBe('INSUFFICIENT_HISTORICAL_DATA');
    });

    it('debe retornar N_A y isAvailable: false cuando currentValue es null', () => {
      const result = evaluateTrend(null, 4500.0);

      expect(result.trend).toBe('N_A');
      expect(result.currentValue).toBeNull();
      expect(result.previousValue).toBe(4500.0);
      expect(result.absoluteChange).toBeNull();
      expect(result.percentageChange).toBeNull();
      expect(result.isAvailable).toBe(false);
    });

    it('debe generar etiquetas dinámicas descriptivas en comparaciones parciales de fechas', () => {
      const labelData = buildDynamicComparisonLabel({
        period: DashboardPeriodEnum.MONTH,
        mode: ComparisonType.LIKE_FOR_LIKE,
        localStartDate: '2026-09-01',
        localEndDate: '2026-09-12', // Mes en curso (parcial MTD)
      });

      expect(labelData.label).toBe(
        'vs. período equivalente del mes anterior (2026-09-01 al 2026-09-12)',
      );
      expect(labelData.shortLabel).toBe('vs. mes ant. (equiv.)');
    });

    it('debe manejar modalidad sin comparación (NONE) retornando etiquetas seguras', () => {
      const labelData = buildDynamicComparisonLabel({
        period: DashboardPeriodEnum.WEEK,
        mode: ComparisonType.NONE,
      });

      expect(labelData.label).toBe('Sin comparación activa');
      expect(labelData.shortLabel).toBe('Sin comp.');
    });
  });
});
