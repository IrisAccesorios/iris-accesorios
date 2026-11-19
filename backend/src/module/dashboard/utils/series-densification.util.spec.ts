import { DashboardGranularity } from '../enums/dashboard.enums';
import {
  densifyTimeSeries,
  generateContinuousBuckets,
  RawTimeSeriesPoint,
  TimeSeriesWindowContext,
} from './series-densification.util';

describe('series-densification.util', () => {
  describe('generateContinuousBuckets', () => {
    it('debe generar exactamente 24 buckets de 1 hora para granularidad HOUR', () => {
      // 2026-10-14 06:00Z a 2026-10-15 06:00Z (Día completo UTC-6)
      const startUtc = new Date('2026-10-14T06:00:00.000Z');
      const endUtcExclusive = new Date('2026-10-15T06:00:00.000Z');

      const context: TimeSeriesWindowContext = {
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.HOUR,
      };

      const buckets = generateContinuousBuckets(context);
      expect(buckets).toHaveLength(24);
      expect(buckets[0].bucket).toBe('00:00');
      expect(buckets[23].bucket).toBe('23:00');
    });

    it('debe generar exactamente 7 buckets diarios para granularidad DAY (semana)', () => {
      const startUtc = new Date('2026-10-05T06:00:00.000Z');
      const endUtcExclusive = new Date('2026-10-12T06:00:00.000Z');

      const context: TimeSeriesWindowContext = {
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.DAY,
      };

      const buckets = generateContinuousBuckets(context);
      expect(buckets).toHaveLength(7);
      expect(buckets[0].bucket).toBe('2026-10-05');
      expect(buckets[6].bucket).toBe('2026-10-11');
    });

    it('debe generar semanas particionadas con corte estricto de mes (Octubre 2026)', () => {
      // Octubre 2026: Inicia un Jueves 1 y termina en Sábado 31 (5 semanas particionadas)
      const startUtc = new Date('2026-10-01T06:00:00.000Z');
      const endUtcExclusive = new Date('2026-11-01T06:00:00.000Z');

      const context: TimeSeriesWindowContext = {
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.WEEK,
      };

      const buckets = generateContinuousBuckets(context);
      expect(buckets).toHaveLength(5);
      expect(buckets[0].bucket).toBe('Semana 1');
      expect(buckets[0].daysCount).toBe(4); // Jueves 1 a Domingo 4
      expect(buckets[0].isPartial).toBe(true);

      expect(buckets[1].bucket).toBe('Semana 2');
      expect(buckets[1].daysCount).toBe(7); // Lunes 5 a Domingo 11
      expect(buckets[1].isPartial).toBe(false);

      expect(buckets[4].bucket).toBe('Semana 5');
      expect(buckets[4].daysCount).toBe(6); // Lunes 26 a Sábado 31
      expect(buckets[4].isPartial).toBe(true);
    });

    it('debe generar 12 buckets mensuales para granularidad MONTH (Año)', () => {
      const startUtc = new Date('2026-01-01T06:00:00.000Z');
      const endUtcExclusive = new Date('2027-01-01T06:00:00.000Z');

      const context: TimeSeriesWindowContext = {
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.MONTH,
      };

      const buckets = generateContinuousBuckets(context);
      expect(buckets).toHaveLength(12);
      expect(buckets[0].bucket).toBe('Ene');
      expect(buckets[11].bucket).toBe('Dic');
    });
  });

  describe('densifyTimeSeries (Zero-Filling)', () => {
    it('debe rellenar con 0.00 y 0 las semanas que no tengan transacciones', () => {
      const startUtc = new Date('2026-10-01T06:00:00.000Z');
      const endUtcExclusive = new Date('2026-11-01T06:00:00.000Z');

      const context: TimeSeriesWindowContext = {
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.WEEK,
      };

      // Solo hubo ventas en Semana 2
      const rawPoints: RawTimeSeriesPoint[] = [
        {
          timeBucket: 'Semana 2',
          revenue: '1540.50',
          salesCount: '12',
        },
      ];

      const densified = densifyTimeSeries(rawPoints, context);
      expect(densified).toHaveLength(5);

      // Semana 1: vacía (Zero-filled)
      expect(densified[0].bucket).toBe('Semana 1');
      expect(densified[0].revenue).toBe(0.0);
      expect(densified[0].salesCount).toBe(0);
      expect(densified[0].averageTicket).toBeNull();

      // Semana 2: con datos
      expect(densified[1].bucket).toBe('Semana 2');
      expect(densified[1].revenue).toBe(1540.5);
      expect(densified[1].salesCount).toBe(12);
      expect(densified[1].averageTicket).toBe(128.38);

      // Semana 3, 4, 5: vacías
      expect(densified[2].revenue).toBe(0.0);
      expect(densified[3].revenue).toBe(0.0);
      expect(densified[4].revenue).toBe(0.0);
    });
  });
});
