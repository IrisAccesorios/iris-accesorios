import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  ServicePositionNormalizer,
  PositionableService,
} from './service-position-normalizer.util';

describe('ServicePositionNormalizer', () => {
  describe('compact', () => {
    it('debe ordenar y recompactar secuencias discontinuas a 1..N sin huecos', () => {
      const items: PositionableService[] = [
        { id: 'b', position: 5 },
        { id: 'a', position: 2 },
      ];

      const result = ServicePositionNormalizer.compact(items);

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({ id: 'a', position: 1 });
      expect(result[1]).toEqual({ id: 'b', position: 2 });
    });

    it('debe manejar listas vacías', () => {
      const result = ServicePositionNormalizer.compact([]);
      expect(result).toEqual([]);
    });
  });

  describe('normalizeForInsert', () => {
    it('debe lanzar BadRequestException si ya hay 6 servicios activos', () => {
      const existing: PositionableService[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
        { id: '3', position: 3 },
        { id: '4', position: 4 },
        { id: '5', position: 5 },
        { id: '6', position: 6 },
      ];

      expect(() =>
        ServicePositionNormalizer.normalizeForInsert(
          existing,
          { id: '7', position: 1 },
          1,
        ),
      ).toThrow(BadRequestException);
    });

    it('debe insertar al final si no se provee desiredPosition', () => {
      const existing: PositionableService[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
      ];

      const result = ServicePositionNormalizer.normalizeForInsert(existing, {
        id: '3',
        position: 0,
      });

      expect(result.normalizedNew.position).toBe(3);
      expect(result.updatedExisting[0].position).toBe(1);
      expect(result.updatedExisting[1].position).toBe(2);
      expect(result.allOrdered.map((b) => b.id)).toEqual(['1', '2', '3']);
    });

    it('debe desplazar los existentes hacia adelante cuando se inserta en posición intermedia', () => {
      const existing: PositionableService[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
        { id: '3', position: 3 },
      ];

      const result = ServicePositionNormalizer.normalizeForInsert(
        existing,
        { id: 'nuevo', position: 0 },
        2,
      );

      expect(result.normalizedNew.position).toBe(2);
      expect(result.updatedExisting.find((s) => s.id === '1')?.position).toBe(
        1,
      );
      expect(result.updatedExisting.find((s) => s.id === '2')?.position).toBe(
        3,
      );
      expect(result.updatedExisting.find((s) => s.id === '3')?.position).toBe(
        4,
      );
      expect(result.allOrdered.map((s) => s.id)).toEqual([
        '1',
        'nuevo',
        '2',
        '3',
      ]);
    });

    it('debe desplazar todos si se inserta en la posición 1', () => {
      const existing: PositionableService[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
      ];

      const result = ServicePositionNormalizer.normalizeForInsert(
        existing,
        { id: 'nuevo', position: 0 },
        1,
      );

      expect(result.normalizedNew.position).toBe(1);
      expect(result.updatedExisting.find((s) => s.id === '1')?.position).toBe(
        2,
      );
      expect(result.updatedExisting.find((s) => s.id === '2')?.position).toBe(
        3,
      );
    });
  });

  describe('normalizeForReorder', () => {
    it('debe lanzar NotFoundException si el id objetivo no existe', () => {
      const existing: PositionableService[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
      ];

      expect(() =>
        ServicePositionNormalizer.normalizeForReorder(
          existing,
          'inexistente',
          1,
        ),
      ).toThrow(NotFoundException);
    });

    it('debe reubicar y recompactar correctamente hacia adelante (1 -> 3)', () => {
      const existing: PositionableService[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
        { id: '3', position: 3 },
      ];

      const result = ServicePositionNormalizer.normalizeForReorder(
        existing,
        '1',
        3,
      );

      expect(result).toHaveLength(3);
      expect(result.find((s) => s.id === '2')?.position).toBe(1);
      expect(result.find((s) => s.id === '3')?.position).toBe(2);
      expect(result.find((s) => s.id === '1')?.position).toBe(3);
    });

    it('debe reubicar y recompactar correctamente hacia atrás (3 -> 1)', () => {
      const existing: PositionableService[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
        { id: '3', position: 3 },
      ];

      const result = ServicePositionNormalizer.normalizeForReorder(
        existing,
        '3',
        1,
      );

      expect(result.find((s) => s.id === '3')?.position).toBe(1);
      expect(result.find((s) => s.id === '1')?.position).toBe(2);
      expect(result.find((s) => s.id === '2')?.position).toBe(3);
    });
  });

  describe('normalizeAfterRemoval', () => {
    it('debe recompactar a 1..N tras remover un elemento intermedio', () => {
      const remaining: PositionableService[] = [
        { id: '1', position: 1 },
        { id: '3', position: 3 },
      ];

      const result = ServicePositionNormalizer.normalizeAfterRemoval(remaining);

      expect(result).toEqual([
        { id: '1', position: 1 },
        { id: '3', position: 2 },
      ]);
    });
  });
});
