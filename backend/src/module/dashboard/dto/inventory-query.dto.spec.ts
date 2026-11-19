import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { InventoryQueryDto } from './inventory-query.dto';

describe('InventoryQueryDto - Validación de Paginación Estricta & Anti-DoS', () => {
  async function validateDto(plain: Record<string, any>) {
    const instance = plainToInstance(InventoryQueryDto, plain);
    return await validate(instance);
  }

  describe('Parámetro page', () => {
    it('debe aplicar el valor predeterminado 1 cuando se omite', async () => {
      const dto = plainToInstance(InventoryQueryDto, {});
      expect(dto.page).toBe(1);
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('debe transformar cadenas numéricas a enteros', async () => {
      const dto = plainToInstance(InventoryQueryDto, { page: '3' });
      expect(dto.page).toBe(3);
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('debe rechazar page menor a 1 (ej. 0 o negativos)', async () => {
      const errorsZero = await validateDto({ page: 0 });
      expect(errorsZero.length).toBeGreaterThan(0);
      expect(JSON.stringify(errorsZero)).toContain(
        'page no puede ser menor a 1',
      );

      const errorsNeg = await validateDto({ page: -2 });
      expect(errorsNeg.length).toBeGreaterThan(0);
    });
  });

  describe('Parámetro pageSize', () => {
    it('debe aplicar el valor predeterminado 20 cuando se omite', async () => {
      const dto = plainToInstance(InventoryQueryDto, {});
      expect(dto.pageSize).toBe(20);
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('debe aceptar valores entre 1 y 100', async () => {
      const dtoMin = plainToInstance(InventoryQueryDto, { pageSize: 1 });
      expect(dtoMin.pageSize).toBe(1);
      expect((await validate(dtoMin)).length).toBe(0);

      const dtoMax = plainToInstance(InventoryQueryDto, { pageSize: 100 });
      expect(dtoMax.pageSize).toBe(100);
      expect((await validate(dtoMax)).length).toBe(0);
    });

    it('debe rechazar pageSize superior a 100 (tope anti-DoS)', async () => {
      const errors = await validateDto({ pageSize: 101 });
      expect(errors.length).toBeGreaterThan(0);
      expect(JSON.stringify(errors)).toContain(
        'pageSize no puede exceder el límite máximo de 100 registros por consulta',
      );
    });

    it('debe rechazar pageSize menor a 1', async () => {
      const errors = await validateDto({ pageSize: 0 });
      expect(errors.length).toBeGreaterThan(0);
      expect(JSON.stringify(errors)).toContain(
        'pageSize no puede ser menor a 1',
      );
    });
  });

  describe('Parámetro branchId', () => {
    it('debe aceptar un UUID v4 válido', async () => {
      const validUuid = 'a1b2c3d4-e5f6-4890-abcd-ef1234567890';
      const dto = plainToInstance(InventoryQueryDto, { branchId: validUuid });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('debe rechazar formatos inválidos de UUID', async () => {
      const errors = await validateDto({ branchId: 'sucursal-no-uuid' });
      expect(errors.length).toBeGreaterThan(0);
      expect(JSON.stringify(errors)).toContain(
        'branchId debe ser un identificador UUID versión 4 válido',
      );
    });

    it('debe ser opcional', async () => {
      const dto = plainToInstance(InventoryQueryDto, {});
      expect(dto.branchId).toBeUndefined();
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });
  });
});
