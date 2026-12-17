import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  HeroBannerPositionNormalizer,
  PositionableHeroBanner,
} from './hero-banner-position-normalizer.util';

describe('HeroBannerPositionNormalizer', () => {
  describe('compact', () => {
    it('debe ordenar y recompactar secuencias discontinuas a 1..N sin huecos', () => {
      const items: PositionableHeroBanner[] = [
        { id: 'b', position: 5 },
        { id: 'a', position: 2 },
      ];

      const result = HeroBannerPositionNormalizer.compact(items);

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({ id: 'a', position: 1 });
      expect(result[1]).toEqual({ id: 'b', position: 2 });
    });

    it('debe manejar listas vacías', () => {
      const result = HeroBannerPositionNormalizer.compact([]);
      expect(result).toEqual([]);
    });
  });

  describe('normalizeForInsert', () => {
    it('debe lanzar BadRequestException si ya hay 3 banners activos', () => {
      const existing: PositionableHeroBanner[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
        { id: '3', position: 3 },
      ];

      expect(() =>
        HeroBannerPositionNormalizer.normalizeForInsert(
          existing,
          { id: '4', position: 1 },
          1,
        ),
      ).toThrow(BadRequestException);
    });

    it('debe insertar al final si no se provee desiredPosition', () => {
      const existing: PositionableHeroBanner[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
      ];

      const result = HeroBannerPositionNormalizer.normalizeForInsert(existing, {
        id: '3',
        position: 0,
      });

      expect(result.normalizedNew.position).toBe(3);
      expect(result.updatedExisting[0].position).toBe(1);
      expect(result.updatedExisting[1].position).toBe(2);
      expect(result.allOrdered.map((b) => b.id)).toEqual(['1', '2', '3']);
    });

    it('debe insertar en posicion 1 y desplazar los existentes hacia adelante', () => {
      const existing: PositionableHeroBanner[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
      ];

      const result = HeroBannerPositionNormalizer.normalizeForInsert(
        existing,
        { id: 'new', position: 0 },
        1,
      );

      expect(result.normalizedNew.position).toBe(1);
      expect(result.updatedExisting[0]).toEqual({ id: '1', position: 2 });
      expect(result.updatedExisting[1]).toEqual({ id: '2', position: 3 });
      expect(result.allOrdered.map((b) => b.id)).toEqual(['new', '1', '2']);
    });

    it('debe insertar en posicion intermedia (posicion 2)', () => {
      const existing: PositionableHeroBanner[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
      ];

      const result = HeroBannerPositionNormalizer.normalizeForInsert(
        existing,
        { id: 'middle', position: 0 },
        2,
      );

      expect(result.normalizedNew.position).toBe(2);
      expect(result.updatedExisting[0]).toEqual({ id: '1', position: 1 });
      expect(result.updatedExisting[1]).toEqual({ id: '2', position: 3 });
      expect(result.allOrdered.map((b) => b.id)).toEqual(['1', 'middle', '2']);
    });
  });

  describe('normalizeForReorder', () => {
    it('debe lanzar NotFoundException si el targetId no existe', () => {
      const banners: PositionableHeroBanner[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
      ];

      expect(() =>
        HeroBannerPositionNormalizer.normalizeForReorder(
          banners,
          'non-existent',
          1,
        ),
      ).toThrow(NotFoundException);
    });

    it('debe mover el banner de la posición 3 a la posición 1', () => {
      const banners: PositionableHeroBanner[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
        { id: '3', position: 3 },
      ];

      const result = HeroBannerPositionNormalizer.normalizeForReorder(
        banners,
        '3',
        1,
      );

      expect(result).toHaveLength(3);
      expect(result[0]).toEqual({ id: '3', position: 1 });
      expect(result[1]).toEqual({ id: '1', position: 2 });
      expect(result[2]).toEqual({ id: '2', position: 3 });
    });

    it('debe mover el banner de la posición 1 a la posición 3', () => {
      const banners: PositionableHeroBanner[] = [
        { id: '1', position: 1 },
        { id: '2', position: 2 },
        { id: '3', position: 3 },
      ];

      const result = HeroBannerPositionNormalizer.normalizeForReorder(
        banners,
        '1',
        3,
      );

      expect(result[0]).toEqual({ id: '2', position: 1 });
      expect(result[1]).toEqual({ id: '3', position: 2 });
      expect(result[2]).toEqual({ id: '1', position: 3 });
    });
  });

  describe('normalizeAfterRemoval', () => {
    it('debe rellenar huecos cuando se elimina el banner del medio', () => {
      const remaining: PositionableHeroBanner[] = [
        { id: '1', position: 1 },
        { id: '3', position: 3 },
      ];

      const result =
        HeroBannerPositionNormalizer.normalizeAfterRemoval(remaining);

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({ id: '1', position: 1 });
      expect(result[1]).toEqual({ id: '3', position: 2 });
    });
  });
});
