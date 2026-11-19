import Decimal from 'decimal.js';
import { BadRequestException } from '@nestjs/common';
import { DashboardGranularity } from '../enums/dashboard.enums';
import {
  formatFinancialDecimal,
  serializeAndValidateTimeSeriesPoints,
  validateCrossReconciliation,
  MAX_TIME_SERIES_POINTS_LIMIT,
} from './series-cross-validation.util';
import { DensifiedTimeSeriesPoint } from './series-densification.util';

describe('series-cross-validation.util', () => {
  describe('formatFinancialDecimal', () => {
    it('debe redondear y formatear correctamente con Decimal.js (ROUND_HALF_UP)', () => {
      expect(formatFinancialDecimal(150.005)).toBe('150.01');
      expect(formatFinancialDecimal('125.404')).toBe('125.40');
      expect(formatFinancialDecimal(new Decimal('80.755'))).toBe('80.76');
      expect(formatFinancialDecimal(null)).toBe('0.00');
      expect(formatFinancialDecimal(undefined)).toBe('0.00');
    });
  });

  describe('serializeAndValidateTimeSeriesPoints', () => {
    const mockPoint = (
      index: number,
      revenue: number,
      salesCount: number,
    ): DensifiedTimeSeriesPoint => ({
      index,
      bucket: `Semana ${index}`,
      label: `Etiqueta ${index}`,
      startUtc: '2026-10-01T06:00:00.000Z',
      endUtcExclusive: '2026-10-08T06:00:00.000Z',
      isPartial: false,
      daysCount: 7,
      revenue,
      salesCount,
      averageTicket: salesCount > 0 ? revenue / salesCount : null,
    });

    it('debe serializar montos como cadenas de texto con precisión de 2 decimales', () => {
      const points = [mockPoint(1, 1500.5, 10), mockPoint(2, 0, 0)];

      const serialized = serializeAndValidateTimeSeriesPoints(
        points,
        DashboardGranularity.WEEK,
      );

      expect(serialized).toHaveLength(2);
      expect(serialized[0].formattedRevenue).toBe('1500.50');
      expect(serialized[0].formattedAverageTicket).toBe('150.05');
      expect(serialized[1].formattedRevenue).toBe('0.00');
      expect(serialized[1].formattedAverageTicket).toBeNull();
    });

    it('debe lanzar BadRequestException si excede el límite máximo de puntos permitidos (Anti-DoS)', () => {
      // Para TODAY/HOUR el límite es 24
      const excessivePoints: DensifiedTimeSeriesPoint[] = Array.from(
        { length: 25 },
        (_, i) => mockPoint(i + 1, 100, 1),
      );

      expect(() =>
        serializeAndValidateTimeSeriesPoints(
          excessivePoints,
          DashboardGranularity.HOUR,
        ),
      ).toThrow(BadRequestException);
    });

    it('debe permitir la cantidad máxima exacta sin lanzar error', () => {
      const allowedPoints: DensifiedTimeSeriesPoint[] = Array.from(
        { length: 24 },
        (_, i) => mockPoint(i + 1, 100, 1),
      );

      const serialized = serializeAndValidateTimeSeriesPoints(
        allowedPoints,
        DashboardGranularity.HOUR,
      );
      expect(serialized).toHaveLength(24);
    });
  });

  describe('validateCrossReconciliation', () => {
    it('debe validar exitosamente cuando la suma de la serie coincide exactamente con el resumen', () => {
      const series = [
        { revenue: 100.5 },
        { revenue: 200.25 },
        { revenue: 199.25 },
      ];
      // Suma total = 500.00
      const summaryNetRevenue = '500.00';

      const report = validateCrossReconciliation(series, summaryNetRevenue);
      expect(report.isBalanced).toBe(true);
      expect(report.seriesTotalRevenue).toBe('500.00');
      expect(report.summaryNetRevenue).toBe('500.00');
      expect(report.absoluteDiscrepancy).toBe('0.0000');
    });

    it('debe tolerar microdiferencias dentro del umbral de tolerancia contable (0.01)', () => {
      const series = [
        { revenue: 33.33 },
        { revenue: 33.33 },
        { revenue: 33.33 },
      ];
      // Suma = 99.99, Resumen = 100.00 (diferencia 0.01)
      const report = validateCrossReconciliation(series, 100.0, {
        tolerance: 0.01,
      });

      expect(report.isBalanced).toBe(true);
      expect(report.absoluteDiscrepancy).toBe('0.0100');
    });

    it('debe arrojar BadRequestException ante discrepancias mayores a la tolerancia', () => {
      const series = [{ revenue: 100.0 }, { revenue: 200.0 }];
      // Suma = 300.00, Resumen = 305.00
      expect(() => validateCrossReconciliation(series, 305.0)).toThrow(
        BadRequestException,
      );
    });

    it('no debe arrojar error si throwOnMismatch es false, retornando isBalanced = false', () => {
      const series = [{ revenue: 100.0 }];
      const report = validateCrossReconciliation(series, 120.0, {
        throwOnMismatch: false,
      });

      expect(report.isBalanced).toBe(false);
      expect(report.seriesTotalRevenue).toBe('100.00');
      expect(report.summaryNetRevenue).toBe('120.00');
    });
  });
});
