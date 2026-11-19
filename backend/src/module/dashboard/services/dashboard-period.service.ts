import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ComparisonType, DashboardPeriodEnum } from '../enums/dashboard.enums';
import { DashboardPeriodQueryDto } from '../dto/dashboard-period-query.dto';
import {
  DATE_PROVIDER,
  DateProvider,
  SystemDateProvider,
} from '../providers/date.provider';

/**
 * Representa la ventana temporal canónica calculada para el Dashboard.
 * Utiliza fronteras locales de calendario y rangos UTC semi-abiertos [startUtc, endUtcExclusive).
 */
export interface DashboardPeriodWindow {
  /** Período solicitado o predeterminado */
  period: DashboardPeriodEnum;
  /** Zona horaria canónica de negocio */
  timezone: string;
  /** Fecha de inicio local en formato estricto YYYY-MM-DD */
  localStartDate: string;
  /** Fecha de fin local inclusiva en formato estricto YYYY-MM-DD */
  localEndDate: string;
  /** Timestamp UTC exacto del inicio del período (inclusivo: >= startUtc) */
  startUtc: Date;
  /** Timestamp UTC exacto de la frontera superior (exclusivo: < endUtcExclusive) */
  endUtcExclusive: Date;
  /** Instante de corte en el que se ejecutó el cálculo */
  asOf: Date;
}

/**
 * Representa la ventana temporal de comparación histórica (Like-for-Like o Ciclo Inmediato Anterior).
 */
export interface DashboardComparisonWindow {
  type: ComparisonType;
  isAvailable: boolean;
  localStartDate?: string;
  localEndDate?: string;
  startUtc?: Date;
  endUtcExclusive?: Date;
}

@Injectable()
export class DashboardPeriodService {
  private readonly logger = new Logger(DashboardPeriodService.name);

  /**
   * Zona horaria oficial del negocio para El Salvador (UTC-6 todo el año, sin DST).
   */
  public static readonly BUSINESS_TIMEZONE = 'America/El_Salvador';
  public static readonly UTC_OFFSET_HOURS = -6;
  public static readonly UTC_OFFSET_ISO = '-06:00';

  constructor(
    @Optional()
    @Inject(DATE_PROVIDER)
    private readonly dateProvider: DateProvider = new SystemDateProvider(),
  ) {}

  /**
   * Calcula la ventana temporal de fechas para el Dashboard a partir de un DTO validado.
   * Si no se envía DTO o período, aplica DashboardPeriodEnum.MONTH por defecto.
   */
  public calculatePeriodWindow(
    queryDto?: DashboardPeriodQueryDto,
  ): DashboardPeriodWindow {
    const startTime = performance.now();
    const asOf = this.dateProvider.now();
    const period = queryDto?.period ?? DashboardPeriodEnum.MONTH;

    let localStartDate: string;
    let localEndDate: string;
    let nextDayAfterEndLocal: string;

    const { year, month, day, isoDay } = this.getLocalCalendarComponents(asOf);

    switch (period) {
      case DashboardPeriodEnum.TODAY: {
        const todayStr = this.formatDateString(year, month, day);
        localStartDate = todayStr;
        localEndDate = todayStr;
        nextDayAfterEndLocal = this.addCalendarDays(todayStr, 1);
        break;
      }

      case DashboardPeriodEnum.WEEK: {
        // Semana ISO: Lunes a Domingo
        const currentMidnightUtc = Date.UTC(year, month - 1, day);
        const daysSinceMonday = isoDay - 1;
        const mondayMidnightUtc =
          currentMidnightUtc - daysSinceMonday * 86_400_000;

        const mondayDate = new Date(mondayMidnightUtc);
        const sundayDate = new Date(mondayMidnightUtc + 6 * 86_400_000);
        const nextMondayDate = new Date(mondayMidnightUtc + 7 * 86_400_000);

        localStartDate = this.formatDateString(
          mondayDate.getUTCFullYear(),
          mondayDate.getUTCMonth() + 1,
          mondayDate.getUTCDate(),
        );
        localEndDate = this.formatDateString(
          sundayDate.getUTCFullYear(),
          sundayDate.getUTCMonth() + 1,
          sundayDate.getUTCDate(),
        );
        nextDayAfterEndLocal = this.formatDateString(
          nextMondayDate.getUTCFullYear(),
          nextMondayDate.getUTCMonth() + 1,
          nextMondayDate.getUTCDate(),
        );
        break;
      }

      case DashboardPeriodEnum.MONTH: {
        // Día 1 del mes hasta el último día del mes
        const daysInCurrentMonth = this.getDaysInMonth(year, month);
        localStartDate = this.formatDateString(year, month, 1);
        localEndDate = this.formatDateString(year, month, daysInCurrentMonth);

        const nextMonthYear = month === 12 ? year + 1 : year;
        const nextMonthNumber = month === 12 ? 1 : month + 1;
        nextDayAfterEndLocal = this.formatDateString(
          nextMonthYear,
          nextMonthNumber,
          1,
        );
        break;
      }

      case DashboardPeriodEnum.YEAR: {
        // 1 de Enero hasta 31 de Diciembre
        localStartDate = this.formatDateString(year, 1, 1);
        localEndDate = this.formatDateString(year, 12, 31);
        nextDayAfterEndLocal = this.formatDateString(year + 1, 1, 1);
        break;
      }

      case DashboardPeriodEnum.CUSTOM: {
        if (!queryDto?.startDate || !queryDto?.endDate) {
          throw new Error(
            "Los parámetros 'startDate' y 'endDate' son obligatorios para el período CUSTOM.",
          );
        }
        localStartDate = queryDto.startDate;
        localEndDate = queryDto.endDate;
        nextDayAfterEndLocal = this.addCalendarDays(queryDto.endDate, 1);
        break;
      }

      default: {
        throw new Error(`Período no soportado: ${String(period)}`);
      }
    }

    const startUtc = this.convertLocalBoundaryToUtc(localStartDate);
    const endUtcExclusive =
      this.convertLocalBoundaryToUtc(nextDayAfterEndLocal);
    const executionTimeMs = Number((performance.now() - startTime).toFixed(3));

    // Registro estructurado JSON seguro (prohíbe PII / datos sensibles)
    this.logger.log(
      JSON.stringify({
        event: 'DASHBOARD_PERIOD_RESOLVED',
        period,
        localStartDate,
        localEndDate,
        timezone: DashboardPeriodService.BUSINESS_TIMEZONE,
        startUtc: startUtc.toISOString(),
        endUtcExclusive: endUtcExclusive.toISOString(),
        asOf: asOf.toISOString(),
        executionTimeMs,
      }),
    );

    return {
      period,
      timezone: DashboardPeriodService.BUSINESS_TIMEZONE,
      localStartDate,
      localEndDate,
      startUtc,
      endUtcExclusive,
      asOf,
    };
  }

  /**
   * Resuelve la ventana de comparación temporal (Like-for-Like o Ciclo Inmediato Anterior).
   */
  public calculateComparisonWindow(
    currentWindow: DashboardPeriodWindow,
    comparisonType: ComparisonType = ComparisonType.LIKE_FOR_LIKE,
  ): DashboardComparisonWindow {
    if (comparisonType === ComparisonType.NONE) {
      return {
        type: ComparisonType.NONE,
        isAvailable: false,
      };
    }

    const durationMs =
      currentWindow.endUtcExclusive.getTime() -
      currentWindow.startUtc.getTime();

    if (comparisonType === ComparisonType.PREVIOUS_PERIOD) {
      // Bloque temporal inmediatamente anterior continuo:
      // endUtcExclusive anterior = startUtc actual
      // startUtc anterior = endUtcExclusive anterior - durationMs
      const previousEndUtcExclusive = new Date(
        currentWindow.startUtc.getTime(),
      );
      const previousStartUtc = new Date(
        previousEndUtcExclusive.getTime() - durationMs,
      );

      return {
        type: ComparisonType.PREVIOUS_PERIOD,
        isAvailable: true,
        startUtc: previousStartUtc,
        endUtcExclusive: previousEndUtcExclusive,
      };
    }

    // Modalidad LIKE_FOR_LIKE (mes anterior o año anterior dependiendo del período)
    if (currentWindow.period === DashboardPeriodEnum.YEAR) {
      // Comparar con el año calendario anterior completo
      const [startYear] = currentWindow.localStartDate.split('-').map(Number);
      const prevYear = startYear - 1;
      const prevLocalStart = this.formatDateString(prevYear, 1, 1);
      const prevLocalEnd = this.formatDateString(prevYear, 12, 31);
      const prevNextDay = this.formatDateString(prevYear + 1, 1, 1);

      return {
        type: ComparisonType.LIKE_FOR_LIKE,
        isAvailable: true,
        localStartDate: prevLocalStart,
        localEndDate: prevLocalEnd,
        startUtc: this.convertLocalBoundaryToUtc(prevLocalStart),
        endUtcExclusive: this.convertLocalBoundaryToUtc(prevNextDay),
      };
    }

    // Para TODAY, WEEK, MONTH o CUSTOM: desplazamiento mensual de fecha
    const [startYear, startMonth, startDay] = currentWindow.localStartDate
      .split('-')
      .map(Number);
    const [endYear, endMonth, endDay] = currentWindow.localEndDate
      .split('-')
      .map(Number);

    const prevStartMonth = startMonth === 1 ? 12 : startMonth - 1;
    const prevStartYear = startMonth === 1 ? startYear - 1 : startYear;
    const daysInPrevStartMonth = this.getDaysInMonth(
      prevStartYear,
      prevStartMonth,
    );
    const safeStartDay = Math.min(startDay, daysInPrevStartMonth);

    const prevEndMonth = endMonth === 1 ? 12 : endMonth - 1;
    const prevEndYear = endMonth === 1 ? endYear - 1 : endYear;
    const daysInPrevEndMonth = this.getDaysInMonth(prevEndYear, prevEndMonth);
    const safeEndDay = Math.min(endDay, daysInPrevEndMonth);

    const prevLocalStart = this.formatDateString(
      prevStartYear,
      prevStartMonth,
      safeStartDay,
    );
    const prevLocalEnd = this.formatDateString(
      prevEndYear,
      prevEndMonth,
      safeEndDay,
    );
    const prevNextDay = this.addCalendarDays(prevLocalEnd, 1);

    return {
      type: ComparisonType.LIKE_FOR_LIKE,
      isAvailable: true,
      localStartDate: prevLocalStart,
      localEndDate: prevLocalEnd,
      startUtc: this.convertLocalBoundaryToUtc(prevLocalStart),
      endUtcExclusive: this.convertLocalBoundaryToUtc(prevNextDay),
    };
  }

  /**
   * Extrae los componentes de calendario (año, mes, día, isoDay) en la zona horaria de negocio.
   */
  public getLocalCalendarComponents(date: Date): {
    year: number;
    month: number;
    day: number;
    isoDay: number;
  } {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: DashboardPeriodService.BUSINESS_TIMEZONE,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
    });

    const parts = formatter.formatToParts(date);
    let year = 0;
    let month = 0;
    let day = 0;
    let weekday = '';

    for (const part of parts) {
      if (part.type === 'year') year = parseInt(part.value, 10);
      else if (part.type === 'month') month = parseInt(part.value, 10);
      else if (part.type === 'day') day = parseInt(part.value, 10);
      else if (part.type === 'weekday') weekday = part.value;
    }

    const isoWeekdayMap: Record<string, number> = {
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
      Sun: 7,
    };

    const isoDay = isoWeekdayMap[weekday] ?? 1;
    return { year, month, day, isoDay };
  }

  /**
   * Convierte una fecha de calendario local (00:00:00.000 local) a su instante exacto UTC.
   * Como America/El_Salvador es UTC-6:
   * 2026-10-12 00:00:00 local -> 2026-10-12T06:00:00.000Z
   */
  public convertLocalBoundaryToUtc(localDateStr: string): Date {
    const isoString = `${localDateStr}T00:00:00.000${DashboardPeriodService.UTC_OFFSET_ISO}`;
    const date = new Date(isoString);
    if (isNaN(date.getTime())) {
      throw new Error(
        `Fecha local inválida para conversión UTC: ${localDateStr}`,
      );
    }
    return date;
  }

  /**
   * Suma o resta días de calendario respetando límites de meses y años bisiestos.
   */
  public addCalendarDays(dateStr: string, daysToAdd: number): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d));
    utcDate.setUTCDate(utcDate.getUTCDate() + daysToAdd);

    const resultYear = utcDate.getUTCFullYear();
    const resultMonth = utcDate.getUTCMonth() + 1;
    const resultDay = utcDate.getUTCDate();

    return this.formatDateString(resultYear, resultMonth, resultDay);
  }

  /**
   * Calcula el número de días en un mes específico (año y mes base 1).
   */
  public getDaysInMonth(year: number, month: number): number {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  /**
   * Formatea año, mes y día al formato canónico ISO 'YYYY-MM-DD'.
   */
  public formatDateString(year: number, month: number, day: number): string {
    const padMonth = String(month).padStart(2, '0');
    const padDay = String(day).padStart(2, '0');
    return `${year}-${padMonth}-${padDay}`;
  }
}
