import {
  DashboardGranularity,
  DashboardPeriodEnum,
} from '../enums/dashboard.enums';

/**
 * Agrupación predeterminada del gráfico según el período seleccionado.
 * CUSTOM mantiene WEEK por compatibilidad; una granularidad explícita prevalece.
 */
export function resolveOverviewGranularity(
  period: DashboardPeriodEnum,
  requested?: DashboardGranularity,
): DashboardGranularity {
  if (requested) return requested;

  switch (period) {
    case DashboardPeriodEnum.TODAY:
      return DashboardGranularity.HOUR;
    case DashboardPeriodEnum.WEEK:
      return DashboardGranularity.DAY;
    case DashboardPeriodEnum.MONTH:
      return DashboardGranularity.WEEK;
    case DashboardPeriodEnum.YEAR:
      return DashboardGranularity.MONTH;
    default:
      return DashboardGranularity.WEEK;
  }
}
