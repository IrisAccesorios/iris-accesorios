import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ComparisonType, DashboardPeriodEnum } from '../enums/dashboard.enums';
import {
  DashboardPeriodService,
  DashboardPeriodWindow,
} from './dashboard-period.service';

/**
 * Representa la ventana temporal canónica de comparación histórica.
 *
 * Satisface los principios de inmutabilidad, coherencia UTC semi-abierta [startUtc, endUtcExclusive)
 * y ventana única centralizada para todos los KPIs y endpoints del Dashboard.
 */
export interface ComparisonWindow {
  /** Modalidad o tipo de comparación aplicada (PREVIOUS_PERIOD, LIKE_FOR_LIKE, NONE) */
  readonly type: ComparisonType;
  /** Indica si la ventana de comparación está activa y disponible para consultas analíticas */
  readonly isAvailable: boolean;
  /** Período base del cual fue derivada */
  readonly period: DashboardPeriodEnum;
  /** Zona horaria canónica de negocio ('America/El_Salvador') */
  readonly timezone: string;
  /** Fecha de inicio local en formato estricto YYYY-MM-DD o null si isAvailable = false */
  readonly localStartDate: string | null;
  /** Fecha de fin local inclusiva en formato estricto YYYY-MM-DD o null si isAvailable = false */
  readonly localEndDate: string | null;
  /** Límite inferior UTC inclusivo [startUtc, ...) o null si isAvailable = false */
  readonly startUtc: Date | null;
  /** Límite superior UTC exclusivo (semi-abierto) [..., endUtcExclusive) o null si isAvailable = false */
  readonly endUtcExclusive: Date | null;
  /** Duración exacta en días naturales de calendario local */
  readonly durationDays: number;
  /** Instante de corte / cálculo heredado de la ventana actual */
  readonly asOf: Date;
  /** Causa explicativa si la comparación no está disponible */
  readonly unavailableReason?: string;
  /** Regla algorítmica específica aplicada para auditoría contable y financiera */
  readonly ruleApplied?: string;
}

/**
 * Contexto temporal unificado e inmutable para el Dashboard.
 *
 * Agrupa la ventana principal y la ventana de comparación oficial derivada.
 * Prohíbe estrictamente a cualquier KPI (ingresos, ventas, ticket promedio, overview)
 * recalcular o bifurcar ventanas comparativas independientes.
 */
export interface DashboardTemporalContext {
  readonly currentWindow: DashboardPeriodWindow;
  readonly comparisonWindow: ComparisonWindow;
}

@Injectable()
export class ComparisonPeriodService {
  private readonly logger = new Logger(ComparisonPeriodService.name);

  constructor(
    @Optional()
    @Inject(DashboardPeriodService)
    private readonly dashboardPeriodService: DashboardPeriodService = new DashboardPeriodService(),
  ) {}

  /**
   * Crea un contexto temporal unificado (currentWindow + comparisonWindow).
   *
   * Garantiza el Principio de Ventana Única Centralizada: tanto el endpoint `/overview`
   * como `/summary` o cualquier sub-sección deben consumir este mismo objeto contextual inmutable.
   *
   * @param currentWindow Ventana temporal canónica actual generada por DashboardPeriodService.
   * @param comparisonType Modalidad de comparación deseada (predeterminado: LIKE_FOR_LIKE).
   */
  public createUnifiedTemporalContext(
    currentWindow: DashboardPeriodWindow,
    comparisonType: ComparisonType = ComparisonType.LIKE_FOR_LIKE,
  ): DashboardTemporalContext {
    this.assertValidCurrentWindow(currentWindow);
    const comparisonWindow = this.deriveComparisonWindow(
      currentWindow,
      comparisonType,
    );

    const context: DashboardTemporalContext = {
      currentWindow: Object.freeze(currentWindow),
      comparisonWindow: Object.freeze(comparisonWindow),
    };

    return Object.freeze(context);
  }

  /**
   * Deriva la ventana de tiempo anterior (`previousWindow`) a partir de la ventana principal
   * (`currentWindow`) y el modo de comparación aprobado.
   *
   * Reglas de Resolución por Período:
   * 1. TODAY y WEEK: Ventana inmediata anterior de idéntica duración en días (Hoy vs Ayer, Semana actual vs Semana anterior).
   * 2. MONTH y YEAR: Período calendario anterior completo (PREVIOUS_PERIOD) o igual avance de días MTD/YTD (LIKE_FOR_LIKE).
   * 3. CUSTOM: Intervalo adyacente anterior con exactamente el mismo número de días naturales locales,
   *    sin solapamiento (previousEndUtc == currentStartUtc).
   * 4. Rangos UTC: Límites semi-abiertos [previousStartUtc, previousEndUtcExclusive) en America/El_Salvador (UTC-6).
   */
  public deriveComparisonWindow(
    currentWindow: DashboardPeriodWindow,
    comparisonType: ComparisonType = ComparisonType.LIKE_FOR_LIKE,
  ): ComparisonWindow {
    this.assertValidCurrentWindow(currentWindow);
    const startTime = performance.now();

    // Caso 1: Comparación desactivada
    if (comparisonType === ComparisonType.NONE) {
      const disabledWindow: ComparisonWindow = {
        type: ComparisonType.NONE,
        isAvailable: false,
        period: currentWindow.period,
        timezone: currentWindow.timezone,
        localStartDate: null,
        localEndDate: null,
        startUtc: null,
        endUtcExclusive: null,
        durationDays: 0,
        asOf: currentWindow.asOf,
        unavailableReason: 'COMPARISON_DISABLED',
        ruleApplied: 'NONE',
      };

      this.logComparisonResolved(disabledWindow, startTime);
      return Object.freeze(disabledWindow);
    }

    let localStartDate: string;
    let localEndDate: string;
    let nextDayAfterEndLocal: string;
    let durationDays: number;
    let ruleApplied: string;

    switch (currentWindow.period) {
      // -----------------------------------------------------------------------
      // TODAY: Ventana inmediata anterior de 1 día (Hoy vs Ayer)
      // -----------------------------------------------------------------------
      case DashboardPeriodEnum.TODAY: {
        const yesterdayStr = this.dashboardPeriodService.addCalendarDays(
          currentWindow.localStartDate,
          -1,
        );
        localStartDate = yesterdayStr;
        localEndDate = yesterdayStr;
        nextDayAfterEndLocal = currentWindow.localStartDate;
        durationDays = 1;
        ruleApplied = 'TODAY_PRIOR_DAY_IDENTICAL_DURATION';
        break;
      }

      // -----------------------------------------------------------------------
      // WEEK: Ventana inmediata anterior de idéntica duración (7 días calendario)
      // Lunes previo a Domingo previo
      // -----------------------------------------------------------------------
      case DashboardPeriodEnum.WEEK: {
        localStartDate = this.dashboardPeriodService.addCalendarDays(
          currentWindow.localStartDate,
          -7,
        );
        localEndDate = this.dashboardPeriodService.addCalendarDays(
          currentWindow.localStartDate,
          -1,
        );
        nextDayAfterEndLocal = currentWindow.localStartDate;
        durationDays = 7;
        ruleApplied = 'WEEK_PRIOR_WEEK_IDENTICAL_DURATION';
        break;
      }

      // -----------------------------------------------------------------------
      // MONTH: Mes calendario anterior completo o avance equivalente (Like-for-Like)
      // -----------------------------------------------------------------------
      case DashboardPeriodEnum.MONTH: {
        const [year, month] = currentWindow.localStartDate
          .split('-')
          .map(Number);

        const prevYear = month === 1 ? year - 1 : year;
        const prevMonth = month === 1 ? 12 : month - 1;
        const daysInPrevMonth = this.dashboardPeriodService.getDaysInMonth(
          prevYear,
          prevMonth,
        );

        const [, , endDay] = currentWindow.localEndDate.split('-').map(Number);
        const daysInCurrentMonth = this.dashboardPeriodService.getDaysInMonth(
          year,
          month,
        );

        // Si es PREVIOUS_PERIOD o si la ventana actual abarca el mes completo:
        // Resuelve como mes calendario anterior completo
        const isFullMonth = endDay === daysInCurrentMonth;

        if (comparisonType === ComparisonType.PREVIOUS_PERIOD || isFullMonth) {
          localStartDate = this.dashboardPeriodService.formatDateString(
            prevYear,
            prevMonth,
            1,
          );
          localEndDate = this.dashboardPeriodService.formatDateString(
            prevYear,
            prevMonth,
            daysInPrevMonth,
          );
          nextDayAfterEndLocal = currentWindow.localStartDate;
          durationDays = daysInPrevMonth;
          ruleApplied =
            comparisonType === ComparisonType.PREVIOUS_PERIOD
              ? 'MONTH_FULL_PRIOR_CALENDAR_MONTH'
              : 'MONTH_LIKE_FOR_LIKE_FULL_CALENDAR_MONTH';
        } else {
          // Modalidad LIKE_FOR_LIKE con mes en curso: regla de igual avance de días (MTD)
          // Clampeo seguro si el mes anterior posee menos días (ej. 31 a 28/29/30)
          const safeEndDay = Math.min(endDay, daysInPrevMonth);
          localStartDate = this.dashboardPeriodService.formatDateString(
            prevYear,
            prevMonth,
            1,
          );
          localEndDate = this.dashboardPeriodService.formatDateString(
            prevYear,
            prevMonth,
            safeEndDay,
          );
          nextDayAfterEndLocal = this.dashboardPeriodService.addCalendarDays(
            localEndDate,
            1,
          );
          durationDays = safeEndDay;
          ruleApplied = 'MONTH_LIKE_FOR_LIKE_MTD_ELAPSED_DAYS';
        }
        break;
      }

      // -----------------------------------------------------------------------
      // YEAR: Año calendario anterior completo o avance equivalente (Like-for-Like)
      // -----------------------------------------------------------------------
      case DashboardPeriodEnum.YEAR: {
        const [year] = currentWindow.localStartDate.split('-').map(Number);
        const prevYear = year - 1;
        const isPrevYearLeap = this.isLeapYear(prevYear);
        const prevYearTotalDays = isPrevYearLeap ? 366 : 365;

        const [, endMonth, endDay] = currentWindow.localEndDate
          .split('-')
          .map(Number);
        const isFullYear = endMonth === 12 && endDay === 31;

        if (comparisonType === ComparisonType.PREVIOUS_PERIOD || isFullYear) {
          localStartDate = this.dashboardPeriodService.formatDateString(
            prevYear,
            1,
            1,
          );
          localEndDate = this.dashboardPeriodService.formatDateString(
            prevYear,
            12,
            31,
          );
          nextDayAfterEndLocal = currentWindow.localStartDate;
          durationDays = prevYearTotalDays;
          ruleApplied =
            comparisonType === ComparisonType.PREVIOUS_PERIOD
              ? 'YEAR_FULL_PRIOR_CALENDAR_YEAR'
              : 'YEAR_LIKE_FOR_LIKE_FULL_CALENDAR_YEAR';
        } else {
          // Modalidad LIKE_FOR_LIKE con año en curso: regla de igual avance de días (YTD)
          const daysInPrevEndMonth = this.dashboardPeriodService.getDaysInMonth(
            prevYear,
            endMonth,
          );
          const safeEndDay = Math.min(endDay, daysInPrevEndMonth);

          localStartDate = this.dashboardPeriodService.formatDateString(
            prevYear,
            1,
            1,
          );
          localEndDate = this.dashboardPeriodService.formatDateString(
            prevYear,
            endMonth,
            safeEndDay,
          );
          nextDayAfterEndLocal = this.dashboardPeriodService.addCalendarDays(
            localEndDate,
            1,
          );
          durationDays = this.calculateDaysBetweenDates(
            localStartDate,
            localEndDate,
          );
          ruleApplied = 'YEAR_LIKE_FOR_LIKE_YTD_ELAPSED_DAYS';
        }
        break;
      }

      // -----------------------------------------------------------------------
      // CUSTOM: Intervalo adyacente anterior contiguo de idéntica duración en días
      // Sin solapamiento: previousEndUtcExclusive == currentWindow.startUtc
      // -----------------------------------------------------------------------
      case DashboardPeriodEnum.CUSTOM: {
        const currentDaysCount = this.calculateDaysBetweenDates(
          currentWindow.localStartDate,
          currentWindow.localEndDate,
        );

        localEndDate = this.dashboardPeriodService.addCalendarDays(
          currentWindow.localStartDate,
          -1,
        );
        localStartDate = this.dashboardPeriodService.addCalendarDays(
          currentWindow.localStartDate,
          -currentDaysCount,
        );
        nextDayAfterEndLocal = currentWindow.localStartDate;
        durationDays = currentDaysCount;
        ruleApplied = 'CUSTOM_ADJACENT_IDENTICAL_DAYS_NON_OVERLAPPING';
        break;
      }

      default: {
        throw new Error(
          `Período de Dashboard no soportado para comparación: ${String(currentWindow.period)}`,
        );
      }
    }

    // Conversión estricta a límites UTC semi-abiertos [startUtc, endUtcExclusive)
    const startUtc =
      this.dashboardPeriodService.convertLocalBoundaryToUtc(localStartDate);

    // Si el fin exclusivo coincide con el inicio de la ventana actual, reutilizamos
    // exactamente la misma instancia startUtc para garantizar contigüidad a nivel de puntero y milisegundo
    const endUtcExclusive =
      nextDayAfterEndLocal === currentWindow.localStartDate
        ? currentWindow.startUtc
        : this.dashboardPeriodService.convertLocalBoundaryToUtc(
            nextDayAfterEndLocal,
          );

    const comparisonWindow: ComparisonWindow = {
      type: comparisonType,
      isAvailable: true,
      period: currentWindow.period,
      timezone: currentWindow.timezone,
      localStartDate,
      localEndDate,
      startUtc,
      endUtcExclusive,
      durationDays,
      asOf: currentWindow.asOf,
      ruleApplied,
    };

    this.logComparisonResolved(comparisonWindow, startTime);
    return Object.freeze(comparisonWindow);
  }

  /**
   * Valida la coherencia estructural y temporal de la ventana actual recibida.
   */
  private assertValidCurrentWindow(window: DashboardPeriodWindow): void {
    if (!window) {
      throw new Error(
        'La ventana principal (currentWindow) es obligatoria para calcular la comparación.',
      );
    }

    if (!window.localStartDate || !window.localEndDate) {
      throw new Error(
        'La ventana principal debe contener localStartDate y localEndDate válidos.',
      );
    }

    if (!window.startUtc || !window.endUtcExclusive) {
      throw new Error(
        'La ventana principal debe contener startUtc y endUtcExclusive UTC definidos.',
      );
    }

    if (window.startUtc.getTime() >= window.endUtcExclusive.getTime()) {
      throw new Error(
        `Fronteras UTC incoherentes en currentWindow: startUtc (${window.startUtc.toISOString()}) >= endUtcExclusive (${window.endUtcExclusive.toISOString()})`,
      );
    }
  }

  /**
   * Calcula el número exacto de días naturales de calendario local entre dos fechas inclusivas YYYY-MM-DD.
   */
  public calculateDaysBetweenDates(
    startDateStr: string,
    endDateStr: string,
  ): number {
    const [startY, startM, startD] = startDateStr.split('-').map(Number);
    const [endY, endM, endD] = endDateStr.split('-').map(Number);

    const startUtc = Date.UTC(startY, startM - 1, startD);
    const endUtc = Date.UTC(endY, endM - 1, endD);

    if (endUtc < startUtc) {
      throw new Error(
        `Rango de fechas invertido: startDate (${startDateStr}) es posterior a endDate (${endDateStr})`,
      );
    }

    const diffDays = Math.round((endUtc - startUtc) / 86_400_000) + 1;
    return diffDays;
  }

  /**
   * Determina si un año calendario es bisiesto según la regla gregoriana estándar.
   */
  public isLeapYear(year: number): boolean {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  }

  /**
   * Registro estructurado seguro en logs sin PII.
   */
  private logComparisonResolved(
    window: ComparisonWindow,
    startTime: number,
  ): void {
    const executionTimeMs = Number((performance.now() - startTime).toFixed(3));
    this.logger.log(
      JSON.stringify({
        event: 'COMPARISON_PERIOD_RESOLVED',
        period: window.period,
        type: window.type,
        isAvailable: window.isAvailable,
        localStartDate: window.localStartDate,
        localEndDate: window.localEndDate,
        startUtc: window.startUtc?.toISOString() ?? null,
        endUtcExclusive: window.endUtcExclusive?.toISOString() ?? null,
        durationDays: window.durationDays,
        ruleApplied: window.ruleApplied,
        executionTimeMs,
      }),
    );
  }
}
