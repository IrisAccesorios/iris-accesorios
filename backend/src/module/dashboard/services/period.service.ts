import { Injectable } from '@nestjs/common';
import { ComparisonType, DashboardGranularity } from '../enums/dashboard.enums';

export interface CalculatedPeriod {
  startDate: Date;
  endDate: Date;
  granularity: DashboardGranularity;
  timezone: string;
}

export interface CalculatedComparison {
  type: ComparisonType;
  startDate?: Date;
  endDate?: Date;
  isAvailable: boolean;
}

@Injectable()
export class PeriodService {
  private readonly defaultTimezone = 'America/El_Salvador';

  /**
   * Resuelve el período temporal principal (actual).
   * Si no se proporcionan fechas, toma por defecto el inicio del mes en curso hasta el momento actual.
   */
  public resolveMainPeriod(
    startDateStr?: string,
    endDateStr?: string,
    granularity: DashboardGranularity = DashboardGranularity.WEEK,
  ): CalculatedPeriod {
    const now = new Date();

    let startDate: Date;
    let endDate: Date;

    if (startDateStr) {
      startDate = new Date(startDateStr);
    } else {
      // Primer día del mes actual a las 00:00:00 UTC
      startDate = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0),
      );
    }

    if (endDateStr) {
      endDate = new Date(endDateStr);
    } else {
      endDate = now;
    }

    return {
      startDate,
      endDate,
      granularity,
      timezone: this.defaultTimezone,
    };
  }

  /**
   * Calcula el rango de fechas equivalente para la comparación histórica.
   * Soporta modalidad Like-for-Like (mismo periodo equivalente) o ciclo completo anterior.
   */
  public resolveComparisonPeriod(
    mainPeriod: CalculatedPeriod,
    comparisonType: ComparisonType = ComparisonType.LIKE_FOR_LIKE,
  ): CalculatedComparison {
    if (comparisonType === ComparisonType.NONE) {
      return {
        type: ComparisonType.NONE,
        isAvailable: false,
      };
    }

    const { startDate, endDate } = mainPeriod;
    const durationMs = endDate.getTime() - startDate.getTime();

    if (comparisonType === ComparisonType.LIKE_FOR_LIKE) {
      // Desplazamiento equivalente al mes anterior manteniendo el día del mes
      const previousStart = new Date(startDate);
      previousStart.setUTCMonth(previousStart.getUTCMonth() - 1);

      const previousEnd = new Date(previousStart.getTime() + durationMs);

      return {
        type: ComparisonType.LIKE_FOR_LIKE,
        startDate: previousStart,
        endDate: previousEnd,
        isAvailable: true,
      };
    }

    // Modalidad PREVIOUS_PERIOD (bloque calendario inmediato anterior)
    const previousEnd = new Date(startDate.getTime() - 1);
    const previousStart = new Date(previousEnd.getTime() - durationMs);

    return {
      type: ComparisonType.PREVIOUS_PERIOD,
      startDate: previousStart,
      endDate: previousEnd,
      isAvailable: true,
    };
  }
}
