import Decimal from 'decimal.js';
import {
  calculateAbsoluteChange,
  calculateQuantitativeVariation,
  safeRound,
  toSafeDecimal,
} from './metric-calculator.util';

describe('MetricCalculatorUtil - Precisión Financiera y Aritmética de Decimales Seguros', () => {
  // =========================================================================
  // 1. ARITMÉTICA DE DECIMALES SEGUROS (PREVENCIÓN DE BUGS IEEE 754)
  // =========================================================================
  describe('1. Prevención de Imprecisiones de Punto Flotante', () => {
    it('debe calcular la diferencia absoluta sin artefactos de coma flotante (ej. 1.4 - 1.2 = 0.2, no 0.19999999999999996)', () => {
      // En JavaScript nativo: 1.4 - 1.2 === 0.19999999999999996
      const nativeDiff = 1.4 - 1.2;
      expect(nativeDiff).not.toBe(0.2);

      const safeDiff = calculateAbsoluteChange(1.4, 1.2);
      expect(safeDiff).toBe(0.2);
    });

    it('debe aplicar redondeo ROUND_HALF_UP exacto en casos de frontera (ej. 1.005 a 2 decimales -> 1.01)', () => {
      // En JavaScript nativo: Math.round(1.005 * 100) / 100 === 1 (por error de representación binaria de 1.005)
      const nativeRound = Math.round(1.005 * 100) / 100;
      expect(nativeRound).toBe(1);

      const rounded = safeRound(1.005, 2);
      expect(rounded).toBe(1.01);
    });

    it('debe calcular la diferencia absoluta exacta con montos monetarios reales de auditoría', () => {
      // current: 24,580.50, previous: 21,300.00 -> diferencia: +3,280.50
      const diff = calculateAbsoluteChange(24580.5, 21300.0);
      expect(diff).toBe(3280.5);
    });

    it('debe convertir strings numéricos con alta fidelidad contable', () => {
      const diff = calculateAbsoluteChange('9999999.99', '1111111.11');
      expect(diff).toBe(8888888.88);
    });

    it('debe manejar instancias existentes de Decimal.js sin doble conversión', () => {
      const current = new Decimal('500.25');
      const previous = new Decimal('300.10');
      const diff = calculateAbsoluteChange(current, previous);
      expect(diff).toBe(200.15);
    });
  });

  // =========================================================================
  // 2. GESTIÓN ESTRICTA DEL DENOMINADOR CERO (previousValue = 0)
  // =========================================================================
  describe('2. Gestión Estricta del Denominador Cero (previousValue === 0)', () => {
    it('debe retornar percentageChange: null y indicator: "N_A" cuando previousValue es 0 y currentValue > 0', () => {
      const result = calculateQuantitativeVariation(1500.0, 0);

      // Prohíbe terminantemente Infinity o NaN en el objeto
      expect(result.percentageChange).toBeNull();
      expect(result.formattedPercentage).toBe('N_A');
      expect(result.indicator).toBe('N_A');
      expect(result.trend).toBe('NEW_GROWTH');
      expect(result.status).toBe('ZERO_PREVIOUS_VALUE');
      expect(result.absoluteChange).toBe(1500.0);
      expect(result.reason).toContain('división por cero prevenida');
    });

    it('debe retornar 0 en percentageChange si la opción treatZeroDenominatorAsZero está habilitada', () => {
      const result = calculateQuantitativeVariation(200.0, 0, {
        treatZeroDenominatorAsZero: true,
      });

      expect(result.percentageChange).toBe(0);
      expect(result.indicator).toBe('N_A');
      expect(result.trend).toBe('NEW_GROWTH');
      expect(result.status).toBe('ZERO_PREVIOUS_VALUE');
    });

    it('debe manejar el caso sin actividad en ambos períodos (0 vs 0) retornando trend NEUTRAL y sin excepciones', () => {
      const result = calculateQuantitativeVariation(0, 0);

      expect(result.currentValue).toBe(0);
      expect(result.previousValue).toBe(0);
      expect(result.absoluteChange).toBe(0);
      expect(result.percentageChange).toBeNull();
      expect(result.formattedPercentage).toBe('N_A');
      expect(result.indicator).toBe('N_A');
      expect(result.trend).toBe('NEUTRAL');
      expect(result.status).toBe('NO_ACTIVITY_BOTH_PERIODS');
    });

    it('debe permitir formatear 0.00% en 0 vs 0 cuando treatZeroDenominatorAsZero es true', () => {
      const result = calculateQuantitativeVariation(0, 0, {
        treatZeroDenominatorAsZero: true,
      });

      expect(result.percentageChange).toBe(0);
      expect(result.formattedPercentage).toBe('0.00%');
      expect(result.indicator).toBe('PERCENTAGE');
      expect(result.trend).toBe('NEUTRAL');
    });
  });

  // =========================================================================
  // 3. CAÍDA TOTAL Y COMPORTAMIENTO CONTABLE (TOTAL DROP)
  // =========================================================================
  describe('3. Detección de Caída Total (Total Drop: current = 0, previous > 0)', () => {
    it('debe calcular exactamente -100.00% con tendencia DOWN cuando las ventas caen a cero', () => {
      const result = calculateQuantitativeVariation(0, 5000.0);

      expect(result.currentValue).toBe(0);
      expect(result.previousValue).toBe(5000.0);
      expect(result.absoluteChange).toBe(-5000.0);
      expect(result.percentageChange).toBe(-100.0);
      expect(result.formattedPercentage).toBe('-100.00%');
      expect(result.indicator).toBe('PERCENTAGE');
      expect(result.trend).toBe('DOWN');
      expect(result.status).toBe('TOTAL_DROP');
    });
  });

  // =========================================================================
  // 4. CÁLCULO ESTÁNDAR Y RENDONDEO FINANCIERO (NORMAL COMPARISON)
  // =========================================================================
  describe('4. Cálculo Normal con Variación Positiva y Negativa', () => {
    it('debe calcular +15.40% para el caso contractual del Dashboard (24580.50 vs 21300.00)', () => {
      // (24580.50 - 21300.00) / 21300.00 * 100 = 15.40140845... -> redondeado a 2 dec: 15.40
      const result = calculateQuantitativeVariation(24580.5, 21300.0);

      expect(result.currentValue).toBe(24580.5);
      expect(result.previousValue).toBe(21300.0);
      expect(result.absoluteChange).toBe(3280.5);
      expect(result.percentageChange).toBe(15.4);
      expect(result.formattedPercentage).toBe('+15.40%');
      expect(result.indicator).toBe('PERCENTAGE');
      expect(result.trend).toBe('UP');
      expect(result.status).toBe('NORMAL');
    });

    it('debe calcular decremento porcentual con tendencia DOWN y signo negativo explícito', () => {
      // current: 800, previous: 1000 -> ((800 - 1000) / 1000) * 100 = -20.00%
      const result = calculateQuantitativeVariation(800, 1000);

      expect(result.absoluteChange).toBe(-200);
      expect(result.percentageChange).toBe(-20.0);
      expect(result.formattedPercentage).toBe('-20.00%');
      expect(result.trend).toBe('DOWN');
      expect(result.indicator).toBe('PERCENTAGE');
    });

    it('debe clasificar variación cero como trend NEUTRAL cuando ambos valores son idénticos y mayores que cero', () => {
      const result = calculateQuantitativeVariation(500.5, 500.5);

      expect(result.absoluteChange).toBe(0);
      expect(result.percentageChange).toBe(0);
      expect(result.formattedPercentage).toBe('0.00%');
      expect(result.trend).toBe('NEUTRAL');
      expect(result.status).toBe('NORMAL');
    });
  });

  // =========================================================================
  // 5. DATOS FALTANTES O NULOS
  // =========================================================================
  describe('5. Manejo de Datos Insuficientes o Nulos', () => {
    it('debe retornar status INSUFFICIENT_HISTORICAL_DATA cuando previousValue es null', () => {
      const result = calculateQuantitativeVariation(1000, null);

      expect(result.currentValue).toBe(1000);
      expect(result.previousValue).toBeNull();
      expect(result.absoluteChange).toBeNull();
      expect(result.percentageChange).toBeNull();
      expect(result.formattedPercentage).toBe('N_A');
      expect(result.indicator).toBe('N_A');
      expect(result.trend).toBe('UNKNOWN');
      expect(result.status).toBe('INSUFFICIENT_HISTORICAL_DATA');
    });

    it('debe retornar status INSUFFICIENT_HISTORICAL_DATA cuando currentValue es null', () => {
      const result = calculateQuantitativeVariation(null, 1000);

      expect(result.currentValue).toBeNull();
      expect(result.previousValue).toBe(1000);
      expect(result.absoluteChange).toBeNull();
      expect(result.percentageChange).toBeNull();
      expect(result.status).toBe('INSUFFICIENT_HISTORICAL_DATA');
    });
  });

  // =========================================================================
  // 6. INMUTABILIDAD DEL RESULTADO
  // =========================================================================
  describe('6. Inmutabilidad en Tiempo de Ejecución', () => {
    it('debe retornar un objeto completamente congelado (Object.isFrozen)', () => {
      const result = calculateQuantitativeVariation(100, 50);
      expect(Object.isFrozen(result)).toBe(true);

      // Intentar mutar debe fallar en modo estricto
      expect(() => {
        (result as any).percentageChange = 999;
      }).toThrow();
    });
  });
});
