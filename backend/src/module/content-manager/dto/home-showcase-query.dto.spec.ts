import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { HomeShowcaseQueryDto } from './home-showcase-query.dto';
import {
  DEFAULT_HOME_SHOWCASE_LIMIT,
  MAX_HOME_SHOWCASE_LIMIT,
} from '../constants/home-showcase.constants';

describe('HomeShowcaseQueryDto (*.spec.ts)', () => {
  it('debe aplicar DEFAULT_HOME_SHOWCASE_LIMIT (8) por defecto cuando no se envía limit', async () => {
    const dto = plainToInstance(HomeShowcaseQueryDto, {});
    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
    expect(dto.limit).toBe(DEFAULT_HOME_SHOWCASE_LIMIT);
    expect(dto.limit).toBe(8);
  });

  it('debe aceptar valores enteros válidos dentro del rango permitido (1 a 20)', async () => {
    const testValues = [1, 5, 8, 15, MAX_HOME_SHOWCASE_LIMIT];

    for (const val of testValues) {
      const dto = plainToInstance(HomeShowcaseQueryDto, { limit: String(val) });
      const errors = await validate(dto);

      expect(errors).toHaveLength(0);
      expect(dto.limit).toBe(val);
    }
  });

  it('debe rechazar limit menor a 1 (ej. 0 o números negativos)', async () => {
    const invalidValues = [0, -1, -10];

    for (const val of invalidValues) {
      const dto = plainToInstance(HomeShowcaseQueryDto, { limit: val });
      const errors = await validate(dto);

      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].constraints).toHaveProperty('min');
    }
  });

  it('debe rechazar limit superior a MAX_HOME_SHOWCASE_LIMIT (20)', async () => {
    const invalidValues = [21, 50, 100];

    for (const val of invalidValues) {
      const dto = plainToInstance(HomeShowcaseQueryDto, { limit: val });
      const errors = await validate(dto);

      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].constraints).toHaveProperty('max');
    }
  });

  it('debe rechazar valores no enteros o cadenas no numéricas', async () => {
    const invalidValues = ['5.5', 'abc', 5.5];

    for (const val of invalidValues) {
      const dto = plainToInstance(HomeShowcaseQueryDto, { limit: val });
      const errors = await validate(dto);

      expect(errors.length).toBeGreaterThan(0);
    }
  });
});
