import { BadRequestException, NotFoundException } from '@nestjs/common';

export interface PositionableHeroBanner {
  id?: string;
  position: number;
  [key: string]: any;
}

export class HeroBannerPositionNormalizer {
  public static readonly MAX_HERO_BANNERS = 3;
  public static readonly MIN_HERO_BANNER_POSITION = 1;

  /**
   * Compacta una lista de banners asegurando que las posiciones
   * sean una secuencia estricta y continua 1..N sin huecos.
   */
  public static compact<T extends PositionableHeroBanner>(banners: T[]): T[] {
    const sorted = [...banners].sort((a, b) => {
      if (a.position !== b.position) {
        return a.position - b.position;
      }
      return (a.id ?? '').localeCompare(b.id ?? '');
    });

    return sorted.map((banner, index) => ({
      ...banner,
      position: index + 1,
    }));
  }

  /**
   * Prepara e inserta un nuevo banner en la posición objetivo especificada (1..3).
   * Desplaza hacia adelante (+1) los banners existentes cuya posición sea >= targetPosition.
   * Valida que no se exceda la cardinalidad máxima permitida (3 banners activos).
   */
  public static normalizeForInsert<T extends PositionableHeroBanner>(
    existingBanners: T[],
    newBanner: T,
    desiredPosition?: number,
  ): {
    updatedExisting: T[];
    normalizedNew: T;
    allOrdered: T[];
  } {
    if (existingBanners.length >= this.MAX_HERO_BANNERS) {
      throw new BadRequestException(
        `Se ha alcanzado el límite máximo de ${this.MAX_HERO_BANNERS} banners activos.`,
      );
    }

    const compacted = this.compact(existingBanners);
    let targetPos = desiredPosition ?? compacted.length + 1;

    if (targetPos < this.MIN_HERO_BANNER_POSITION) {
      targetPos = this.MIN_HERO_BANNER_POSITION;
    }
    if (targetPos > compacted.length + 1) {
      targetPos = compacted.length + 1;
    }

    const updatedExisting = compacted.map((banner) => {
      if (banner.position >= targetPos) {
        return {
          ...banner,
          position: banner.position + 1,
        };
      }
      return { ...banner };
    });

    const normalizedNew = {
      ...newBanner,
      position: targetPos,
    };

    const allOrdered = [...updatedExisting, normalizedNew].sort(
      (a, b) => a.position - b.position,
    );

    return {
      updatedExisting,
      normalizedNew,
      allOrdered,
    };
  }

  /**
   * Reubica un banner existente en una nueva posición (1..3) y recompacta
   * la secuencia completa a 1..N sin duplicados ni huecos.
   */
  public static normalizeForReorder<T extends PositionableHeroBanner>(
    banners: T[],
    targetId: string,
    targetPosition: number,
  ): T[] {
    const existing = banners.find((b) => b.id === targetId);
    if (!existing) {
      throw new NotFoundException(
        `No se encontró el hero banner con ID ${targetId} para reordenar.`,
      );
    }

    const clampedPosition = Math.max(
      this.MIN_HERO_BANNER_POSITION,
      Math.min(targetPosition, banners.length),
    );

    const remaining = banners
      .filter((b) => b.id !== targetId)
      .sort((a, b) => a.position - b.position);

    remaining.splice(clampedPosition - 1, 0, { ...existing });

    return remaining.map((banner, index) => ({
      ...banner,
      position: index + 1,
    }));
  }

  /**
   * Normaliza los banners restantes tras eliminar lógicamente (soft-delete) o desactivar
   * un banner, reajustando la secuencia a 1..N.
   */
  public static normalizeAfterRemoval<T extends PositionableHeroBanner>(
    remainingBanners: T[],
  ): T[] {
    return this.compact(remainingBanners);
  }
}
