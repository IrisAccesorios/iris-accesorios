import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { TopProductsQueryDto } from './top-products-query.dto';
import { DashboardPeriodEnum } from '../enums/dashboard.enums';

describe('TopProductsQueryDto - Validación de Parámetros de Entrada & Anti-DoS', () => {
  async function validateDto(plain: Record<string, any>) {
    const instance = plainToInstance(TopProductsQueryDto, plain);
    return await validate(instance);
  }

  describe('Parámetro limit (Tope Anti-DoS y Transformación)', () => {
    it('debe aplicar el valor predeterminado 5 cuando limit no es enviado', async () => {
      const dto = plainToInstance(TopProductsQueryDto, {});
      expect(dto.limit).toBe(5);
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('debe transformar cadenas numéricas a enteros válidos', async () => {
      const dto = plainToInstance(TopProductsQueryDto, { limit: '15' });
      expect(dto.limit).toBe(15);
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('debe aceptar el valor mínimo permitido (limit = 1)', async () => {
      const dto = plainToInstance(TopProductsQueryDto, { limit: 1 });
      expect(dto.limit).toBe(1);
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('debe aceptar el valor máximo permitido (limit = 50)', async () => {
      const dto = plainToInstance(TopProductsQueryDto, { limit: 50 });
      expect(dto.limit).toBe(50);
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('debe rechazar valores menores a 1 (ej. limit = 0 o negativos)', async () => {
      const errorsZero = await validateDto({ limit: 0 });
      expect(errorsZero.length).toBeGreaterThan(0);
      expect(JSON.stringify(errorsZero)).toContain(
        'limit no puede ser menor a 1',
      );

      const errorsNeg = await validateDto({ limit: -5 });
      expect(errorsNeg.length).toBeGreaterThan(0);
    });

    it('debe rechazar valores que excedan el tope máximo anti-DoS de 50 (ej. limit = 51, 100)', async () => {
      const errorsOver = await validateDto({ limit: 51 });
      expect(errorsOver.length).toBeGreaterThan(0);
      expect(JSON.stringify(errorsOver)).toContain(
        'limit no puede exceder el límite máximo de 50 registros por consulta',
      );

      const errorsDoS = await validateDto({ limit: 1000 });
      expect(errorsDoS.length).toBeGreaterThan(0);
    });

    it('debe rechazar valores no enteros o cadenas alfanuméricas', async () => {
      const errorsStr = await validateDto({ limit: 'invalido' });
      expect(errorsStr.length).toBeGreaterThan(0);
      expect(JSON.stringify(errorsStr)).toContain(
        'limit debe ser un número entero',
      );

      const errorsFloat = await validateDto({ limit: 4.75 });
      expect(errorsFloat.length).toBeGreaterThan(0);
    });
  });

  describe('Parámetro branchId (Sanitización y Validación UUID v4)', () => {
    it('debe aceptar un UUID v4 canónico válido', async () => {
      const validUuid = 'a1b2c3d4-e5f6-4890-abcd-ef1234567890';
      const dto = plainToInstance(TopProductsQueryDto, {
        branchId: validUuid,
      });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('debe rechazar cadenas que no cumplan con el formato UUID versión 4', async () => {
      const invalidUuids = ['12345', 'no-es-uuid', 'xyz-1234-5678'];
      for (const uuid of invalidUuids) {
        const errors = await validateDto({ branchId: uuid });
        expect(errors.length).toBeGreaterThan(0);
        expect(JSON.stringify(errors)).toContain(
          'branchId debe ser un identificador UUID versión 4 válido',
        );
      }
    });

    it('debe permitir branchId ausente o indefinido (ámbito global)', async () => {
      const dto = plainToInstance(TopProductsQueryDto, {});
      expect(dto.branchId).toBeUndefined();
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });
  });

  describe('Herencia de Consistencia de Período (DashboardPeriodQueryDto)', () => {
    it('debe aplicar período MONTH por defecto', async () => {
      const dto = plainToInstance(TopProductsQueryDto, {});
      expect(dto.period).toBe(DashboardPeriodEnum.MONTH);
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('debe rechazar fechas personalizadas cuando el período no es CUSTOM', async () => {
      const errors = await validateDto({
        period: DashboardPeriodEnum.MONTH,
        startDate: '2026-10-01',
      });
      expect(errors.length).toBeGreaterThan(0);
      expect(JSON.stringify(errors)).toContain(
        'startDate solo está permitido cuando period es CUSTOM',
      );
    });

    it('debe requerir startDate y endDate cuando el período es CUSTOM', async () => {
      const errors = await validateDto({
        period: DashboardPeriodEnum.CUSTOM,
      });
      expect(errors.length).toBeGreaterThan(0);
      expect(JSON.stringify(errors)).toContain(
        'startDate es obligatorio cuando period es CUSTOM',
      );
    });

    it('debe aprobar CUSTOM con rango válido y no invertido dentro de 366 días', async () => {
      const errors = await validateDto({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2026-10-01',
        endDate: '2026-10-15',
        limit: 10,
        branchId: 'a1b2c3d4-e5f6-4890-abcd-ef1234567890',
      });
      expect(errors.length).toBe(0);
    });

    it('debe rechazar CUSTOM con fechas invertidas', async () => {
      const errors = await validateDto({
        period: DashboardPeriodEnum.CUSTOM,
        startDate: '2026-10-20',
        endDate: '2026-10-01',
      });
      expect(errors.length).toBeGreaterThan(0);
      expect(JSON.stringify(errors)).toContain('Rango invertido inválido');
    });
  });
});
