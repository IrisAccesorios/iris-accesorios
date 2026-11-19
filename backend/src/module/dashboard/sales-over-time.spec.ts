import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { BadRequestException } from '@nestjs/common';
import { SalesOverTimeRepository } from './repositories/sales-over-time.repository';
import { DashboardGranularity } from './enums/dashboard.enums';
import {
  densifyTimeSeries,
  RawTimeSeriesPoint,
} from './utils/series-densification.util';
import {
  serializeAndValidateTimeSeriesPoints,
  validateCrossReconciliation,
} from './utils/series-cross-validation.util';

describe('Sales Over Time - Suite de Pruebas de Borde y Rendimiento (sales-over-time.spec.ts)', () => {
  let repository: SalesOverTimeRepository;
  let mockDataSource: Partial<DataSource>;
  let mockQueryBuilder: any;

  beforeEach(async () => {
    mockQueryBuilder = {
      innerJoin: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      setParameters: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([]),
      getRawOne: jest.fn().mockResolvedValue({}),
    };

    mockDataSource = {
      getRepository: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SalesOverTimeRepository,
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    repository = module.get<SalesOverTimeRepository>(SalesOverTimeRepository);
  });

  describe('1. Transacciones en Fronteras Temporales (Midnight / 00:00:00.000 Local)', () => {
    it('debe imputar exactamente en el primer bucket una transacción ocurrida a las 00:00:00.000 local', () => {
      // 00:00:00 local en El Salvador (UTC-6) corresponde a las 06:00:00.000Z
      const startUtc = new Date('2026-10-14T06:00:00.000Z');
      const endUtcExclusive = new Date('2026-10-15T06:00:00.000Z');

      const rawPoints: RawTimeSeriesPoint[] = [
        {
          timeBucket: new Date('2026-10-14T06:00:00.000Z'), // 00:00:00 local
          revenue: '100.00',
          salesCount: 1,
        },
      ];

      const densified = densifyTimeSeries(rawPoints, {
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.HOUR,
      });

      expect(densified).toHaveLength(24);
      // El bucket de las 00:00 debe tener la venta
      expect(densified[0].bucket).toBe('00:00');
      expect(densified[0].revenue).toBe(100.0);
      expect(densified[0].salesCount).toBe(1);

      // El bucket previo o siguiente no debe tenerla
      expect(densified[1].revenue).toBe(0.0);
      expect(densified[1].salesCount).toBe(0);
    });

    it('debe excluir una transacción ocurrida exactamente en el límite superior endUtcExclusive', () => {
      // Ventana semi-abierta [startUtc, endUtcExclusive)
      const startUtc = new Date('2026-10-14T06:00:00.000Z');
      const endUtcExclusive = new Date('2026-10-15T06:00:00.000Z');

      const rawPoints: RawTimeSeriesPoint[] = [
        {
          // Transacción ocurrida exactamente en endUtcExclusive (pertenece al día siguiente)
          timeBucket: new Date('2026-10-15T06:00:00.000Z'),
          revenue: '500.00',
          salesCount: 1,
        },
      ];

      const densified = densifyTimeSeries(rawPoints, {
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.HOUR,
      });

      // Ningún bucket del día actual debe capturar la transacción de la frontera exclusiva
      const totalRevenue = densified.reduce((acc, p) => acc + p.revenue, 0);
      expect(totalRevenue).toBe(0.0);
    });
  });

  describe('2. Transacciones al Cierre de Mes y Primer Día del Mes Siguiente', () => {
    it('debe separar estrictamente ventas de fin de mes (31 Octubre) y principio de mes (1 Noviembre)', () => {
      // Octubre 2026 completo: 2026-10-01T06:00:00.000Z a 2026-11-01T06:00:00.000Z
      const startUtc = new Date('2026-10-01T06:00:00.000Z');
      const endUtcExclusive = new Date('2026-11-01T06:00:00.000Z');

      const rawPoints: RawTimeSeriesPoint[] = [
        {
          // 31 de Octubre a las 23:59:59 local (05:59:59Z del 1 de Noviembre)
          timeBucket: new Date('2026-11-01T05:59:59.000Z'),
          revenue: '350.00',
          salesCount: 2,
        },
      ];

      const densified = densifyTimeSeries(rawPoints, {
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.WEEK,
      });

      expect(densified).toHaveLength(5);
      // La transacción debe caer en Semana 5 (última semana de Octubre)
      expect(densified[4].bucket).toBe('Semana 5');
      expect(densified[4].revenue).toBe(350.0);
      expect(densified[4].salesCount).toBe(2);

      // Verificación de cuadre contable
      const crossValidation = validateCrossReconciliation(densified, 350.0);
      expect(crossValidation.isBalanced).toBe(true);
    });
  });

  describe('3. Períodos y Días Completos sin Ninguna Venta (Densificación / Zero-Filling)', () => {
    it('debe retornar 7 puntos diarios con exactamente 0.00 y 0 para una semana sin ventas', () => {
      const startUtc = new Date('2026-10-05T06:00:00.000Z');
      const endUtcExclusive = new Date('2026-10-12T06:00:00.000Z');

      const densified = densifyTimeSeries([], {
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.DAY,
      });

      expect(densified).toHaveLength(7);
      densified.forEach((point) => {
        expect(point.revenue).toBe(0.0);
        expect(point.salesCount).toBe(0);
        expect(point.averageTicket).toBeNull();
      });

      const serialized = serializeAndValidateTimeSeriesPoints(
        densified,
        DashboardGranularity.DAY,
      );

      serialized.forEach((point) => {
        expect(point.formattedRevenue).toBe('0.00');
        expect(point.formattedAverageTicket).toBeNull();
      });
    });
  });

  describe('4. Prueba de Rendimiento (Performance Benchmark)', () => {
    it('debe densificar, validar y serializar 366 días (año bisiesto) en menos de 50 milisegundos', () => {
      const startUtc = new Date('2024-01-01T06:00:00.000Z');
      const endUtcExclusive = new Date('2025-01-01T06:00:00.000Z');

      // Generar 366 puntos sintéticos simulando historial de alta concurrencia
      const syntheticRawPoints: RawTimeSeriesPoint[] = [];
      const curr = new Date(startUtc);
      while (curr.getTime() < endUtcExclusive.getTime()) {
        syntheticRawPoints.push({
          timeBucket: new Date(curr),
          revenue: (Math.random() * 5000 + 100).toFixed(2),
          salesCount: Math.floor(Math.random() * 50) + 1,
        });
        curr.setDate(curr.getDate() + 1);
      }

      expect(syntheticRawPoints).toHaveLength(366);

      const startTime = performance.now();

      // Ejecutar densificación
      const densified = densifyTimeSeries(syntheticRawPoints, {
        startUtc,
        endUtcExclusive,
        granularity: DashboardGranularity.DAY,
      });

      // Ejecutar serialización y validación Anti-DoS
      const serialized = serializeAndValidateTimeSeriesPoints(
        densified,
        DashboardGranularity.DAY,
      );

      const totalRevenue = serialized.reduce((acc, p) => acc + p.revenue, 0);

      // Ejecutar validación cruzada
      const crossValidation = validateCrossReconciliation(
        serialized,
        totalRevenue,
      );

      const durationMs = performance.now() - startTime;

      expect(serialized).toHaveLength(366);
      expect(crossValidation.isBalanced).toBe(true);
      expect(durationMs).toBeLessThan(50); // Benchmark exigente: < 50ms para 366 registros
    });
  });
});
