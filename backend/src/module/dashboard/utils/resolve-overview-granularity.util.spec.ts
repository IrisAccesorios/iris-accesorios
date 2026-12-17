import {
  DashboardGranularity,
  DashboardPeriodEnum,
} from '../enums/dashboard.enums';
import { resolveOverviewGranularity } from './resolve-overview-granularity.util';

describe('Agrupación del dashboard por período', () => {
  it.each([
    [DashboardPeriodEnum.TODAY, DashboardGranularity.HOUR],
    [DashboardPeriodEnum.WEEK, DashboardGranularity.DAY],
    [DashboardPeriodEnum.MONTH, DashboardGranularity.WEEK],
    [DashboardPeriodEnum.YEAR, DashboardGranularity.MONTH],
  ])(
    'resuelve %s en %s cuando el frontend omite granularity',
    (period, expected) => {
      expect(resolveOverviewGranularity(period)).toBe(expected);
    },
  );

  it('respeta el valor explícito enviado por el frontend', () => {
    expect(
      resolveOverviewGranularity(
        DashboardPeriodEnum.MONTH,
        DashboardGranularity.DAY,
      ),
    ).toBe(DashboardGranularity.DAY);
  });

  it('mantiene WEEK para el período personalizado sin granularidad', () => {
    expect(resolveOverviewGranularity(DashboardPeriodEnum.CUSTOM)).toBe(
      DashboardGranularity.WEEK,
    );
  });
});
