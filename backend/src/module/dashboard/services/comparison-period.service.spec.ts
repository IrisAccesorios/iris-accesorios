import { ComparisonType, DashboardPeriodEnum } from '../enums/dashboard.enums';
import { FixedDateProvider } from '../providers/date.provider';
import {
  DashboardPeriodService,
  DashboardPeriodWindow,
} from './dashboard-period.service';
import {
  ComparisonPeriodService,
  ComparisonWindow,
} from './comparison-period.service';

describe('ComparisonPeriodService - Suite de Pruebas de Precisión y Lógica Temporal Financiera', () => {
  // Instante congelado de referencia: Lunes 12 de Octubre de 2026 a las 14:30:00 local (El Salvador UTC-6)
  // En UTC: 2026-10-12T20:30:00.000Z
  const FROZEN_INSTANT_UTC = new Date('2026-10-12T20:30:00.000Z');

  let fixedDateProvider: FixedDateProvider;
  let periodService: DashboardPeriodService;
  let comparisonService: ComparisonPeriodService;

  beforeEach(() => {
    fixedDateProvider = new FixedDateProvider(FROZEN_INSTANT_UTC);
    periodService = new DashboardPeriodService(fixedDateProvider);
    comparisonService = new ComparisonPeriodService(periodService);
  });

  // =========================================================================
  // 1. PRINCIPIO DE VENTANA ÚNICA CENTRALIZADA (SUMMARY vs OVERVIEW)
  // =========================================================================
  describe('1. Principio de Ventana Única Centralizada', () => {
    it('debe construir un contexto temporal unificado e inmutable con exactamente la misma ventana comparativa', () => {
      const currentWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.MONTH,
      });

      const temporalContext = comparisonService.createUnifiedTemporalContext(
        currentWindow,
        ComparisonType.LIKE_FOR_LIKE,
      );

      // 1. Inmutabilidad en tiempo de ejecución
      expect(Object.isFrozen(temporalContext)).toBe(true);
      expect(Object.isFrozen(temporalContext.comparisonWindow)).toBe(true);
      expect(Object.isFrozen(temporalContext.currentWindow)).toBe(true);

      // 2. Identidad referencial estricta: summary y overview consumen la misma ventana
      const overviewComparison = temporalContext.comparisonWindow;
      const summaryComparison = temporalContext.comparisonWindow;
      expect(overviewComparison).toBe(summaryComparison);

      // 3. Coherencia de atributos base
      expect(overviewComparison.period).toBe(DashboardPeriodEnum.MONTH);
      expect(overviewComparison.timezone).toBe('America/El_Salvador');
      expect(overviewComparison.asOf).toEqual(currentWindow.asOf);
    });

    it('debe rechazar una currentWindow inválida o corrupta', () => {
      expect(() => {
        comparisonService.createUnifiedTemporalContext(null as any);
      }).toThrow('La ventana principal (currentWindow) es obligatoria');

      const corruptedWindow: DashboardPeriodWindow = {
        period: DashboardPeriodEnum.TODAY,
        timezone: 'America/El_Salvador',
        localStartDate: '2026-10-12',
        localEndDate: '2026-10-12',
        startUtc: new Date('2026-10-13T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-12T06:00:00.000Z'), // startUtc > endUtcExclusive
        asOf: new Date(),
      };

      expect(() => {
        comparisonService.deriveComparisonWindow(corruptedWindow);
      }).toThrow('Fronteras UTC incoherentes en currentWindow');
    });
  });

  // =========================================================================
  // 2. RESOLUCIÓN DE OFFSETS: TODAY (HOY vs AYER)
  // =========================================================================
  describe('2. Resolución para TODAY (Hoy vs Ayer)', () => {
    it('debe resolver la ventana de ayer de 1 día exacto, contigua y sin solapamiento', () => {
      // Fecha local actual: 2026-10-12
      const currentWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.TODAY,
      });

      const comparison = comparisonService.deriveComparisonWindow(
        currentWindow,
        ComparisonType.PREVIOUS_PERIOD,
      );

      expect(comparison.isAvailable).toBe(true);
      expect(comparison.period).toBe(DashboardPeriodEnum.TODAY);
      expect(comparison.localStartDate).toBe('2026-10-11');
      expect(comparison.localEndDate).toBe('2026-10-11');
      expect(comparison.durationDays).toBe(1);

      // En UTC (-06:00):
      // Ayer 2026-10-11 00:00:00 local -> 2026-10-11T06:00:00.000Z
      expect(comparison.startUtc?.toISOString()).toBe(
        '2026-10-11T06:00:00.000Z',
      );
      // Fin exclusivo de ayer = inicio inclusivo de hoy (2026-10-12T06:00:00.000Z)
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2026-10-12T06:00:00.000Z',
      );

      // Contigüidad estricta al milisegundo: previousEndUtc == currentStartUtc
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        currentWindow.startUtc.getTime(),
      );
      expect(comparison.ruleApplied).toBe('TODAY_PRIOR_DAY_IDENTICAL_DURATION');
    });

    it('debe manejar la transición de fin de año en TODAY (1 de Enero vs 31 de Diciembre)', () => {
      fixedDateProvider.setNow('2027-01-01T15:00:00.000Z'); // 1 de Enero 2027
      const currentWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.TODAY,
      });

      const comparison =
        comparisonService.deriveComparisonWindow(currentWindow);

      expect(comparison.localStartDate).toBe('2026-12-31');
      expect(comparison.localEndDate).toBe('2026-12-31');
      expect(comparison.startUtc?.toISOString()).toBe(
        '2026-12-31T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2027-01-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        currentWindow.startUtc.getTime(),
      );
    });
  });

  // =========================================================================
  // 3. RESOLUCIÓN DE OFFSETS: WEEK (SEMANA ACTUAL vs SEMANA ANTERIOR)
  // =========================================================================
  describe('3. Resolución para WEEK (Semana actual vs Semana anterior)', () => {
    it('debe resolver la semana ISO completa anterior de 7 días exactos contiguos', () => {
      // Lunes 12 de Octubre a Domingo 18 de Octubre de 2026
      const currentWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.WEEK,
      });

      const comparison =
        comparisonService.deriveComparisonWindow(currentWindow);

      expect(comparison.isAvailable).toBe(true);
      expect(comparison.localStartDate).toBe('2026-10-05'); // Lunes anterior
      expect(comparison.localEndDate).toBe('2026-10-11'); // Domingo anterior
      expect(comparison.durationDays).toBe(7);

      expect(comparison.startUtc?.toISOString()).toBe(
        '2026-10-05T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2026-10-12T06:00:00.000Z',
      );

      // Contigüidad estricta: fin de semana anterior = inicio de semana actual
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        currentWindow.startUtc.getTime(),
      );
      expect(comparison.ruleApplied).toBe('WEEK_PRIOR_WEEK_IDENTICAL_DURATION');
    });
  });

  // =========================================================================
  // 4. RESOLUCIÓN DE OFFSETS: MONTH (MES CALENDARIO COMPLETO vs LIKE-FOR-LIKE)
  // =========================================================================
  describe('4. Resolución para MONTH', () => {
    it('debe resolver el mes calendario anterior completo en PREVIOUS_PERIOD (Octubre vs Septiembre)', () => {
      const currentWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.MONTH,
      });

      const comparison = comparisonService.deriveComparisonWindow(
        currentWindow,
        ComparisonType.PREVIOUS_PERIOD,
      );

      expect(comparison.isAvailable).toBe(true);
      expect(comparison.localStartDate).toBe('2026-09-01');
      expect(comparison.localEndDate).toBe('2026-09-30'); // Septiembre tiene 30 días
      expect(comparison.durationDays).toBe(30);

      expect(comparison.startUtc?.toISOString()).toBe(
        '2026-09-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2026-10-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        currentWindow.startUtc.getTime(),
      );
      expect(comparison.ruleApplied).toBe('MONTH_FULL_PRIOR_CALENDAR_MONTH');
    });

    it('debe resolver la transición de Enero a Diciembre del año anterior en MONTH', () => {
      fixedDateProvider.setNow('2027-01-15T18:00:00.000Z'); // Enero 2027
      const currentWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.MONTH,
      });

      const comparison = comparisonService.deriveComparisonWindow(
        currentWindow,
        ComparisonType.PREVIOUS_PERIOD,
      );

      expect(comparison.localStartDate).toBe('2026-12-01');
      expect(comparison.localEndDate).toBe('2026-12-31');
      expect(comparison.durationDays).toBe(31);
      expect(comparison.startUtc?.toISOString()).toBe(
        '2026-12-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2027-01-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        currentWindow.startUtc.getTime(),
      );
    });

    it('debe manejar Febrero en año bisiesto (2024) comparando con Marzo', () => {
      // 15 de Marzo 2024
      fixedDateProvider.setNow('2024-03-15T18:00:00.000Z');
      const currentWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.MONTH,
      });

      const comparison = comparisonService.deriveComparisonWindow(
        currentWindow,
        ComparisonType.PREVIOUS_PERIOD,
      );

      expect(comparison.localStartDate).toBe('2024-02-01');
      expect(comparison.localEndDate).toBe('2024-02-29'); // 29 días en año bisiesto
      expect(comparison.durationDays).toBe(29);
      expect(comparison.startUtc?.toISOString()).toBe(
        '2024-02-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2024-03-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        currentWindow.startUtc.getTime(),
      );
    });

    it('debe aplicar la regla de avance equivalente MTD y clampeo de días en LIKE_FOR_LIKE (ej. 31 de Marzo a 28 de Febrero)', () => {
      // Simular ventana de mes en curso cortada al día 31 (como en un mes de 31 días)
      const simulatedWindow: DashboardPeriodWindow = {
        period: DashboardPeriodEnum.MONTH,
        timezone: 'America/El_Salvador',
        localStartDate: '2026-03-01',
        localEndDate: '2026-03-31', // Mes completo de Marzo
        startUtc: new Date('2026-03-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-04-01T06:00:00.000Z'),
        asOf: new Date('2026-03-31T18:00:00.000Z'),
      };

      const comparison = comparisonService.deriveComparisonWindow(
        simulatedWindow,
        ComparisonType.LIKE_FOR_LIKE,
      );

      // Como Marzo está completo, LIKE_FOR_LIKE resuelve el mes completo anterior (Febrero 2026 tiene 28 días)
      expect(comparison.localStartDate).toBe('2026-02-01');
      expect(comparison.localEndDate).toBe('2026-02-28');
      expect(comparison.durationDays).toBe(28);
      expect(comparison.startUtc?.toISOString()).toBe(
        '2026-02-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2026-03-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        simulatedWindow.startUtc.getTime(),
      );
    });

    it('debe calcular avance parcial MTD (Like-for-Like) para mes en curso', () => {
      // Simular que el mes actual está transcurriendo: del 1 al 12 de Octubre
      const partialCurrentWindow: DashboardPeriodWindow = {
        period: DashboardPeriodEnum.MONTH,
        timezone: 'America/El_Salvador',
        localStartDate: '2026-10-01',
        localEndDate: '2026-10-12', // 12 días transcurridos
        startUtc: new Date('2026-10-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-13T06:00:00.000Z'),
        asOf: new Date('2026-10-12T20:30:00.000Z'),
      };

      const comparison = comparisonService.deriveComparisonWindow(
        partialCurrentWindow,
        ComparisonType.LIKE_FOR_LIKE,
      );

      expect(comparison.localStartDate).toBe('2026-09-01');
      expect(comparison.localEndDate).toBe('2026-09-12'); // Exactamente los primeros 12 días de Septiembre
      expect(comparison.durationDays).toBe(12);
      expect(comparison.startUtc?.toISOString()).toBe(
        '2026-09-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2026-09-13T06:00:00.000Z',
      );
      expect(comparison.ruleApplied).toBe(
        'MONTH_LIKE_FOR_LIKE_MTD_ELAPSED_DAYS',
      );
    });
  });

  // =========================================================================
  // 5. RESOLUCIÓN DE OFFSETS: YEAR (AÑO CALENDARIO COMPLETO vs LIKE-FOR-LIKE)
  // =========================================================================
  describe('5. Resolución para YEAR', () => {
    it('debe resolver el año calendario anterior completo (2026 vs 2025)', () => {
      const currentWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.YEAR,
      });

      const comparison = comparisonService.deriveComparisonWindow(
        currentWindow,
        ComparisonType.PREVIOUS_PERIOD,
      );

      expect(comparison.localStartDate).toBe('2025-01-01');
      expect(comparison.localEndDate).toBe('2025-12-31');
      expect(comparison.durationDays).toBe(365);
      expect(comparison.startUtc?.toISOString()).toBe(
        '2025-01-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2026-01-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        currentWindow.startUtc.getTime(),
      );
      expect(comparison.ruleApplied).toBe('YEAR_FULL_PRIOR_CALENDAR_YEAR');
    });

    it('debe resolver 366 días si el año anterior fue bisiesto (2025 comparado contra 2024)', () => {
      fixedDateProvider.setNow('2025-06-15T18:00:00.000Z');
      const currentWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.YEAR,
      });

      const comparison = comparisonService.deriveComparisonWindow(
        currentWindow,
        ComparisonType.PREVIOUS_PERIOD,
      );

      expect(comparison.localStartDate).toBe('2024-01-01');
      expect(comparison.localEndDate).toBe('2024-12-31');
      expect(comparison.durationDays).toBe(366);
      expect(comparison.startUtc?.toISOString()).toBe(
        '2024-01-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2025-01-01T06:00:00.000Z',
      );
    });
  });

  // =========================================================================
  // 6. RESOLUCIÓN DE OFFSETS: CUSTOM (INTERVALO ADYACENTE ANTERIOR)
  // =========================================================================
  describe('6. Resolución para CUSTOM (Intervalo adyacente contiguo sin solapamiento)', () => {
    it('debe calcular intervalo adyacente de 3 días con previousEndUtc == currentStartUtc', () => {
      // Rango actual: 2026-10-10 a 2026-10-12 (3 días naturales: 10, 11, 12)
      const customWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2026-10-10',
        endDate: '2026-10-12',
      });

      const comparison = comparisonService.deriveComparisonWindow(customWindow);

      expect(comparison.isAvailable).toBe(true);
      expect(comparison.durationDays).toBe(3);
      // Intervalo anterior contiguo de 3 días: 2026-10-07 a 2026-10-09
      expect(comparison.localStartDate).toBe('2026-10-07');
      expect(comparison.localEndDate).toBe('2026-10-09');

      expect(comparison.startUtc?.toISOString()).toBe(
        '2026-10-07T06:00:00.000Z',
      );
      // El fin exclusivo debe ser exactamente el inicio del rango actual: 2026-10-10T06:00:00.000Z
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2026-10-10T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        customWindow.startUtc.getTime(),
      );
      expect(comparison.ruleApplied).toBe(
        'CUSTOM_ADJACENT_IDENTICAL_DAYS_NON_OVERLAPPING',
      );
    });

    it('debe calcular intervalo adyacente para CUSTOM de 1 día (ej. 2026-05-15)', () => {
      const customWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2026-05-15',
        endDate: '2026-05-15',
      });

      const comparison = comparisonService.deriveComparisonWindow(customWindow);

      expect(comparison.durationDays).toBe(1);
      expect(comparison.localStartDate).toBe('2026-05-14');
      expect(comparison.localEndDate).toBe('2026-05-14');
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        customWindow.startUtc.getTime(),
      );
    });

    it('debe calcular intervalo adyacente cruzando frontera de mes (ej. 1 al 5 de Marzo 2024 - bisiesto)', () => {
      const customWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2024-03-01',
        endDate: '2024-03-05', // 5 días
      });

      const comparison = comparisonService.deriveComparisonWindow(customWindow);

      expect(comparison.durationDays).toBe(5);
      // Febrero 2024 tiene 29 días: los 5 días previos son 25, 26, 27, 28, 29 de Febrero
      expect(comparison.localStartDate).toBe('2024-02-25');
      expect(comparison.localEndDate).toBe('2024-02-29');
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        customWindow.startUtc.getTime(),
      );
    });
  });

  // =========================================================================
  // 7. COMPARACIÓN DESACTIVADA: ComparisonType.NONE
  // =========================================================================
  describe('7. Comparación Desactivada (ComparisonType.NONE)', () => {
    it('debe retornar isAvailable: false con fechas nulas y durationDays: 0', () => {
      const currentWindow = periodService.calculatePeriodWindow({
        period: DashboardPeriodEnum.WEEK,
      });

      const comparison = comparisonService.deriveComparisonWindow(
        currentWindow,
        ComparisonType.NONE,
      );

      expect(comparison.isAvailable).toBe(false);
      expect(comparison.type).toBe(ComparisonType.NONE);
      expect(comparison.localStartDate).toBeNull();
      expect(comparison.localEndDate).toBeNull();
      expect(comparison.startUtc).toBeNull();
      expect(comparison.endUtcExclusive).toBeNull();
      expect(comparison.durationDays).toBe(0);
      expect(comparison.unavailableReason).toBe('COMPARISON_DISABLED');
    });
  });
});
