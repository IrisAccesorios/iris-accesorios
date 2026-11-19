import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ComparisonType, DashboardPeriodEnum } from '../enums/dashboard.enums';
import { DashboardPeriodQueryDto } from '../dto/dashboard-period-query.dto';
import { FixedDateProvider } from '../providers/date.provider';
import { DashboardPeriodService } from './dashboard-period.service';

describe('DashboardPeriodService - Suite de Pruebas de Precisión Temporal', () => {
  // Instante congelado base: Lunes 12 de Octubre de 2026 a las 14:30:00 hora local (El Salvador UTC-6)
  // En UTC: 2026-10-12T20:30:00.000Z
  const DEFAULT_INSTANT_UTC = new Date('2026-10-12T20:30:00.000Z');

  let service: DashboardPeriodService;
  let fixedDateProvider: FixedDateProvider;

  beforeEach(() => {
    fixedDateProvider = new FixedDateProvider(DEFAULT_INSTANT_UTC);
    service = new DashboardPeriodService(fixedDateProvider);
  });

  // =========================================================================
  // 1. AÑO BISIESTO (FEBRERO Y AÑO COMPLETO)
  // =========================================================================
  describe('1. Escenarios de Años Bisiestos y Febrero', () => {
    it('debe calcular exactamente 29 días para Febrero en año bisiesto (2024)', () => {
      // 15 de febrero de 2024 a las 10:00 local (16:00 UTC)
      fixedDateProvider.setNow('2024-02-15T16:00:00.000Z');

      const window = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.MONTH,
      });

      expect(window.period).toBe(DashboardPeriodEnum.MONTH);
      expect(window.localStartDate).toBe('2024-02-01');
      expect(window.localEndDate).toBe('2024-02-29'); // Año bisiesto tiene 29 días

      // En UTC: 2024-02-01 00:00:00 local -> 2024-02-01T06:00:00.000Z
      expect(window.startUtc.toISOString()).toBe('2024-02-01T06:00:00.000Z');
      // Fin exclusivo: 2024-03-01 00:00:00 local -> 2024-03-01T06:00:00.000Z
      expect(window.endUtcExclusive.toISOString()).toBe(
        '2024-03-01T06:00:00.000Z',
      );

      const durationMs =
        window.endUtcExclusive.getTime() - window.startUtc.getTime();
      const durationDays = durationMs / (24 * 60 * 60 * 1000);
      expect(durationDays).toBe(29);
    });

    it('debe calcular exactamente 28 días para Febrero en año no bisiesto (2026)', () => {
      // 10 de febrero de 2026 a las 10:00 local
      fixedDateProvider.setNow('2026-02-10T16:00:00.000Z');

      const window = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.MONTH,
      });

      expect(window.localStartDate).toBe('2026-02-01');
      expect(window.localEndDate).toBe('2026-02-28');
      expect(window.startUtc.toISOString()).toBe('2026-02-01T06:00:00.000Z');
      expect(window.endUtcExclusive.toISOString()).toBe(
        '2026-03-01T06:00:00.000Z',
      );

      const durationDays =
        (window.endUtcExclusive.getTime() - window.startUtc.getTime()) /
        (24 * 60 * 60 * 1000);
      expect(durationDays).toBe(28);
    });

    it('debe calcular 366 días de duración para el período YEAR en año bisiesto (2024)', () => {
      fixedDateProvider.setNow('2024-06-15T18:00:00.000Z');

      const window = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.YEAR,
      });

      expect(window.localStartDate).toBe('2024-01-01');
      expect(window.localEndDate).toBe('2024-12-31');
      expect(window.startUtc.toISOString()).toBe('2024-01-01T06:00:00.000Z');
      expect(window.endUtcExclusive.toISOString()).toBe(
        '2025-01-01T06:00:00.000Z',
      );

      const durationDays =
        (window.endUtcExclusive.getTime() - window.startUtc.getTime()) /
        (24 * 60 * 60 * 1000);
      expect(durationDays).toBe(366);
    });

    it('debe calcular 365 días de duración para el período YEAR en año común (2026)', () => {
      fixedDateProvider.setNow('2026-06-15T18:00:00.000Z');

      const window = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.YEAR,
      });

      expect(window.localStartDate).toBe('2026-01-01');
      expect(window.localEndDate).toBe('2026-12-31');
      expect(window.startUtc.toISOString()).toBe('2026-01-01T06:00:00.000Z');
      expect(window.endUtcExclusive.toISOString()).toBe(
        '2027-01-01T06:00:00.000Z',
      );

      const durationDays =
        (window.endUtcExclusive.getTime() - window.startUtc.getTime()) /
        (24 * 60 * 60 * 1000);
      expect(durationDays).toBe(365);
    });
  });

  // =========================================================================
  // 2. ÚLTIMO DÍA DEL MES / FIN DE AÑO (31 DE DICIEMBRE)
  // =========================================================================
  describe('2. Transiciones de Fin de Año y Último Día del Mes', () => {
    it('debe calcular la ventana TODAY ejecutada el 31 de Diciembre a las 23:59:59 local sin desbordarse al año siguiente', () => {
      // 31 de Diciembre de 2026 a las 23:59:59 hora local (-06:00)
      // Corresponde en UTC al 1 de Enero de 2027 a las 05:59:59 UTC
      fixedDateProvider.setNow('2027-01-01T05:59:59.000Z');

      const window = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.TODAY,
      });

      expect(window.localStartDate).toBe('2026-12-31');
      expect(window.localEndDate).toBe('2026-12-31');
      expect(window.startUtc.toISOString()).toBe('2026-12-31T06:00:00.000Z');
      // El límite exclusivo debe ser exactamente el inicio del nuevo año local (2027-01-01 00:00 local = 06:00 UTC)
      expect(window.endUtcExclusive.toISOString()).toBe(
        '2027-01-01T06:00:00.000Z',
      );
    });

    it('debe calcular el período MONTH ejecutado el 31 de Diciembre apuntando endUtcExclusive al 1 de Enero del año siguiente', () => {
      fixedDateProvider.setNow('2026-12-31T20:00:00.000Z');

      const window = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.MONTH,
      });

      expect(window.localStartDate).toBe('2026-12-01');
      expect(window.localEndDate).toBe('2026-12-31');
      expect(window.startUtc.toISOString()).toBe('2026-12-01T06:00:00.000Z');
      expect(window.endUtcExclusive.toISOString()).toBe(
        '2027-01-01T06:00:00.000Z',
      );

      const durationDays =
        (window.endUtcExclusive.getTime() - window.startUtc.getTime()) /
        (24 * 60 * 60 * 1000);
      expect(durationDays).toBe(31);
    });

    it('debe calcular el período MONTH ejecutado el 30 de Abril apuntando endUtcExclusive al 1 de Mayo', () => {
      // 30 de Abril de 2026
      fixedDateProvider.setNow('2026-04-30T18:00:00.000Z');

      const window = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.MONTH,
      });

      expect(window.localStartDate).toBe('2026-04-01');
      expect(window.localEndDate).toBe('2026-04-30'); // Abril tiene 30 días
      expect(window.startUtc.toISOString()).toBe('2026-04-01T06:00:00.000Z');
      expect(window.endUtcExclusive.toISOString()).toBe(
        '2026-05-01T06:00:00.000Z',
      );

      const durationDays =
        (window.endUtcExclusive.getTime() - window.startUtc.getTime()) /
        (24 * 60 * 60 * 1000);
      expect(durationDays).toBe(30);
    });
  });

  // =========================================================================
  // 3. PUNTOS DE BORDE EXACTOS Y EVALUACIÓN DE CONDICIÓN SQL
  // =========================================================================
  describe('3. Puntos de Borde Exactos e Inclusión SQL [startUtc, endUtcExclusive)', () => {
    // Función auxiliar que replica exactamente la semántica de consulta SQL:
    // WHERE tx_date >= startUtc AND tx_date < endUtcExclusive
    function isTransactionIncludedInWindow(
      txDate: Date,
      window: { startUtc: Date; endUtcExclusive: Date },
    ): boolean {
      return (
        txDate.getTime() >= window.startUtc.getTime() &&
        txDate.getTime() < window.endUtcExclusive.getTime()
      );
    }

    it('debe incluir exactamente la transacción que ocurre a las 00:00:00.000 local (frontera inferior)', () => {
      const window = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.TODAY,
      });

      // Transacción exactamente a las 00:00:00.000 local (2026-10-12T06:00:00.000Z)
      const txAtMidnightStart = new Date(window.startUtc.getTime());
      expect(isTransactionIncludedInWindow(txAtMidnightStart, window)).toBe(
        true,
      );
    });

    it('debe excluir la transacción que ocurrió 1 milisegundo antes de la frontera inferior', () => {
      const window = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.TODAY,
      });

      const txOneMsBefore = new Date(window.startUtc.getTime() - 1);
      expect(isTransactionIncludedInWindow(txOneMsBefore, window)).toBe(false);
    });

    it('debe incluir la transacción que ocurrió 1 milisegundo antes del límite superior', () => {
      const window = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.TODAY,
      });

      const txLastMsOfDay = new Date(window.endUtcExclusive.getTime() - 1);
      expect(isTransactionIncludedInWindow(txLastMsOfDay, window)).toBe(true);
    });

    it('debe excluir estrictamente la transacción que ocurrió exactamente a las 00:00:00.000 local del día siguiente (límite superior exclusivo)', () => {
      const window = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.TODAY,
      });

      // Transacción exactamente a la medianoche del día siguiente (frontera exclusiva)
      const txAtMidnightNextDay = new Date(window.endUtcExclusive.getTime());
      expect(isTransactionIncludedInWindow(txAtMidnightNextDay, window)).toBe(
        false,
      );
    });

    it('garantiza contigüidad perfecta sin gaps ni solapamientos entre días sucesivos', () => {
      // Día 1: 12 de Octubre
      fixedDateProvider.setNow('2026-10-12T15:00:00.000Z');
      const windowDay1 = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.TODAY,
      });

      // Día 2: 13 de Octubre
      fixedDateProvider.setNow('2026-10-13T15:00:00.000Z');
      const windowDay2 = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.TODAY,
      });

      // El límite final exclusivo del Día 1 debe ser idéntico al inicio inclusivo del Día 2
      expect(windowDay1.endUtcExclusive.getTime()).toBe(
        windowDay2.startUtc.getTime(),
      );
    });
  });

  // =========================================================================
  // 4. VALIDACIÓN DE ERRORES E INVALIDEZ
  // =========================================================================
  describe('4. Rechazo e Invalidez de Parámetros', () => {
    async function validateQuery(dtoPlain: Record<string, any>) {
      const instance = plainToInstance(DashboardPeriodQueryDto, dtoPlain);
      return await validate(instance);
    }

    it('debe rechazar fechas imposibles en el calendario como 2026-02-30 mediante el DTO', async () => {
      const errors = await validateQuery({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2026-02-30',
        endDate: '2026-03-05',
      });

      expect(errors.length).toBeGreaterThan(0);
      const startErrors = errors.find((e) => e.property === 'startDate');
      expect(startErrors?.constraints).toBeDefined();
    });

    it('debe rechazar rangos invertidos (startDate posterior a endDate)', async () => {
      const errors = await validateQuery({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2026-05-15',
        endDate: '2026-05-01',
      });

      expect(errors.length).toBeGreaterThan(0);
      // El error de rango invertido lo captura el decorador a nivel de clase
      const classLevelError = errors.find(
        (e) => e.constraints?.DashboardPeriodIntegrity,
      );
      expect(classLevelError?.constraints?.DashboardPeriodIntegrity).toContain(
        'no puede ser posterior a',
      );
    });

    it('debe rechazar intervalos que excedan el límite de 366 días', async () => {
      const errors = await validateQuery({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2025-01-01',
        endDate: '2026-02-15', // ~410 días
      });

      expect(errors.length).toBeGreaterThan(0);
      const integrityError = errors.find(
        (e) => e.constraints?.DashboardPeriodIntegrity,
      );
      expect(integrityError?.constraints?.DashboardPeriodIntegrity).toContain(
        '366 días',
      );
    });

    it('debe lanzar excepción en calculatePeriodWindow si CUSTOM no incluye fechas', () => {
      expect(() => {
        service.calculatePeriodWindow({
          period: DashboardPeriodEnum.CUSTOM,
        });
      }).toThrow("Los parámetros 'startDate' y 'endDate' son obligatorios");
    });

    it('debe lanzar error si el período no es soportado en el switch', () => {
      expect(() => {
        service.calculatePeriodWindow({
          period: 'DESCONOCIDO' as any,
        });
      }).toThrow('Período no soportado: DESCONOCIDO');
    });

    it('debe lanzar error si se ingresa una cadena de fecha local no válida para conversión UTC', () => {
      expect(() => {
        service.convertLocalBoundaryToUtc('fecha-invalida');
      }).toThrow('Fecha local inválida para conversión UTC');
    });
  });

  // =========================================================================
  // 5. VENTANAS DE COMPARACIÓN HISTÓRICA (LIKE-FOR-LIKE Y PREVIOUS_PERIOD)
  // =========================================================================
  describe('5. Comparación Histórica (Like-for-Like y Previous Period)', () => {
    it('debe calcular la comparación PREVIOUS_PERIOD como un bloque contiguo inmediatamente anterior', () => {
      const currentWindow = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.WEEK,
      });

      const comparison = service.calculateComparisonWindow(
        currentWindow,
        ComparisonType.PREVIOUS_PERIOD,
      );

      expect(comparison.isAvailable).toBe(true);
      expect(comparison.type).toBe(ComparisonType.PREVIOUS_PERIOD);

      // El fin de la comparación debe ser exactamente el inicio del período actual
      expect(comparison.endUtcExclusive?.getTime()).toBe(
        currentWindow.startUtc.getTime(),
      );

      // La duración de ambos períodos debe ser idéntica (7 días)
      const currentDuration =
        currentWindow.endUtcExclusive.getTime() -
        currentWindow.startUtc.getTime();
      const compDuration =
        comparison.endUtcExclusive!.getTime() - comparison.startUtc!.getTime();
      expect(compDuration).toBe(currentDuration);
    });

    it('debe calcular la comparación LIKE_FOR_LIKE para el período YEAR hacia el año calendario anterior', () => {
      const currentWindow = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.YEAR,
      });

      const comparison = service.calculateComparisonWindow(
        currentWindow,
        ComparisonType.LIKE_FOR_LIKE,
      );

      expect(comparison.isAvailable).toBe(true);
      expect(comparison.localStartDate).toBe('2025-01-01');
      expect(comparison.localEndDate).toBe('2025-12-31');
      expect(comparison.startUtc?.toISOString()).toBe(
        '2025-01-01T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2026-01-01T06:00:00.000Z',
      );
    });

    it('debe manejar correctamente el ajuste de día en LIKE_FOR_LIKE cuando el mes anterior tiene menos días (ej. 31 de Marzo a Febrero)', () => {
      // 31 de Marzo de 2026
      fixedDateProvider.setNow('2026-03-31T18:00:00.000Z');

      const customWindow = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2026-03-31',
        endDate: '2026-03-31',
      });

      const comparison = service.calculateComparisonWindow(
        customWindow,
        ComparisonType.LIKE_FOR_LIKE,
      );

      // Febrero 2026 tiene 28 días, por lo que el día 31 se ajusta automáticamente al último día válido (28)
      expect(comparison.isAvailable).toBe(true);
      expect(comparison.localStartDate).toBe('2026-02-28');
      expect(comparison.localEndDate).toBe('2026-02-28');
      expect(comparison.startUtc?.toISOString()).toBe(
        '2026-02-28T06:00:00.000Z',
      );
      expect(comparison.endUtcExclusive?.toISOString()).toBe(
        '2026-03-01T06:00:00.000Z',
      );
    });

    it('debe retornar isAvailable: false cuando comparisonType es NONE', () => {
      const currentWindow = service.calculatePeriodWindow({
        period: DashboardPeriodEnum.MONTH,
      });

      const comparison = service.calculateComparisonWindow(
        currentWindow,
        ComparisonType.NONE,
      );

      expect(comparison.isAvailable).toBe(false);
      expect(comparison.type).toBe(ComparisonType.NONE);
    });
  });
});
