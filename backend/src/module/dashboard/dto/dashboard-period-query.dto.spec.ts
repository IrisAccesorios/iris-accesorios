import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import {
  DashboardPeriodQueryDto,
  validateStrictCalendarDate,
} from './dashboard-period-query.dto';
import { DashboardPeriodEnum } from '../enums/dashboard.enums';

describe('DashboardPeriodQueryDto & Validaciones de Período', () => {
  // Helper para ejecutar la validación de class-validator
  async function validateDto(plain: Record<string, any>) {
    const instance = plainToInstance(DashboardPeriodQueryDto, plain);
    return await validate(instance);
  }

  describe('validateStrictCalendarDate', () => {
    it('debe aprobar fechas válidas en formato YYYY-MM-DD', () => {
      expect(validateStrictCalendarDate('2026-10-12').isValid).toBe(true);
      expect(validateStrictCalendarDate('2024-02-29').isValid).toBe(true); // 2024 bisiesto
      expect(validateStrictCalendarDate('2026-12-31').isValid).toBe(true);
    });

    it('debe rechazar formatos que no sigan YYYY-MM-DD', () => {
      expect(validateStrictCalendarDate('12-10-2026').isValid).toBe(false);
      expect(validateStrictCalendarDate('2026/10/12').isValid).toBe(false);
      expect(validateStrictCalendarDate('2026-10').isValid).toBe(false);
      expect(validateStrictCalendarDate('invalido').isValid).toBe(false);
    });

    it('debe rechazar fechas imposibles en el calendario', () => {
      // Febrero 30 nunca existe
      expect(validateStrictCalendarDate('2026-02-30').isValid).toBe(false);
      // Junio solo tiene 30 días
      expect(validateStrictCalendarDate('2025-06-31').isValid).toBe(false);
      // 2026 no es bisiesto, febrero no tiene día 29
      expect(validateStrictCalendarDate('2026-02-29').isValid).toBe(false);
      // Mes 13 inexistente
      expect(validateStrictCalendarDate('2026-13-01').isValid).toBe(false);
      // Día 00 inexistente
      expect(validateStrictCalendarDate('2026-05-00').isValid).toBe(false);
    });
  });

  describe('Períodos Predefinidos (TODAY, WEEK, MONTH, YEAR)', () => {
    it('debe aplicar valor por defecto MONTH cuando period no es provisto', async () => {
      const dto = plainToInstance(DashboardPeriodQueryDto, {});
      expect(dto.period).toBe(DashboardPeriodEnum.MONTH);
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('debe aprobar TODAY, WEEK, MONTH y YEAR cuando no se envían fechas', async () => {
      for (const p of [
        DashboardPeriodEnum.TODAY,
        DashboardPeriodEnum.WEEK,
        DashboardPeriodEnum.MONTH,
        DashboardPeriodEnum.YEAR,
      ]) {
        const errors = await validateDto({ period: p });
        expect(errors.length).toBe(0);
      }
    });

    it('debe rechazar presencia de startDate o endDate cuando period no es CUSTOM', async () => {
      const errors = await validateDto({
        period: DashboardPeriodEnum.MONTH,
        startDate: '2026-10-01',
      });
      expect(errors.length).toBeGreaterThan(0);
      const message = JSON.stringify(errors);
      expect(message).toContain('solo está permitido cuando period es CUSTOM');
    });
  });

  describe('Período Personalizado (CUSTOM)', () => {
    it('debe exigir obligatoriamente startDate y endDate cuando period es CUSTOM', async () => {
      const errors = await validateDto({ period: DashboardPeriodEnum.CUSTOM });
      expect(errors.length).toBeGreaterThan(0);
      const message = JSON.stringify(errors);
      expect(message).toContain('startDate es obligatorio');
    });

    it('debe rechazar fechas inválidas en startDate o endDate', async () => {
      const errors = await validateDto({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2026-02-30', // Inexistente
        endDate: '2026-03-05',
      });
      expect(errors.length).toBeGreaterThan(0);
      const message = JSON.stringify(errors);
      expect(message).toContain('físicamente inexistente');
    });

    it('debe rechazar rangos invertidos (startDate > endDate)', async () => {
      const errors = await validateDto({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2026-10-15',
        endDate: '2026-10-01',
      });
      expect(errors.length).toBeGreaterThan(0);
      const message = JSON.stringify(errors);
      expect(message).toContain('Rango invertido inválido');
    });

    it('debe rechazar intervalos que excedan el límite de 366 días', async () => {
      const errors = await validateDto({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2025-01-01',
        endDate: '2026-02-01', // 396 días
      });
      expect(errors.length).toBeGreaterThan(0);
      const message = JSON.stringify(errors);
      expect(message).toContain(
        'excede el límite máximo permitido de 366 días',
      );
    });

    it('debe aprobar rangos válidos dentro de los 366 días', async () => {
      const errors = await validateDto({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2026-01-01',
        endDate: '2026-12-31', // 364 días
      });
      expect(errors.length).toBe(0);
    });
  });
});
