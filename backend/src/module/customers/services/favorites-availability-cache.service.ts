import { Injectable, Logger } from '@nestjs/common';
import { FavoriteProductSummaryDto } from '../dto/favorite-response.dto';

export interface CachedFavoriteProductSummary {
  productId: string;
  branchId: string | null;
  summary: FavoriteProductSummaryDto;
  inStock: boolean;
  version: number;
  cachedAt: number; // epoch ms
  expiresAt: number; // epoch ms
}

export interface FavoritesCacheStats {
  hits: number;
  misses: number;
  invalidations: number;
  staleEventsRejected: number;
  activeEntries: number;
}

@Injectable()
export class FavoritesAvailabilityCacheService {
  private readonly logger = new Logger(FavoritesAvailabilityCacheService.name);
  private readonly cache = new Map<string, CachedFavoriteProductSummary>();
  private hits = 0;
  private misses = 0;
  private invalidations = 0;
  private staleEventsRejected = 0;

  // TTL predeterminado: 60 segundos
  private readonly defaultTtlMs = 60_000;

  private buildKey(productId: string, branchId?: string | null): string {
    const branchKey =
      branchId && branchId !== 'null' && branchId !== 'undefined'
        ? branchId
        : 'global';
    return `${productId}:${branchKey}`;
  }

  /**
   * Obtiene la proyección comercial y disponibilidad en cache para favoritos.
   * Latencia objetivo < 2ms. Retorna null en cache miss o si la entrada expiró.
   */
  get(
    productId: string,
    branchId?: string | null,
  ): FavoriteProductSummaryDto | null {
    if (!productId) return null;
    const key = this.buildKey(productId, branchId);
    const entry = this.cache.get(key);

    if (!entry) {
      this.misses++;
      return null;
    }

    // Comprobación de TTL
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      this.misses++;
      return null;
    }

    this.hits++;
    return entry.summary;
  }

  /**
   * Almacena en cache la disponibilidad de un producto favorito con versión y TTL.
   */
  set(
    productId: string,
    branchId: string | null | undefined,
    summary: FavoriteProductSummaryDto,
    version = 1,
    ttlMs?: number,
  ): void {
    if (!productId || !summary) return;
    const key = this.buildKey(productId, branchId);
    const now = Date.now();
    const effectiveTtl = ttlMs ?? this.defaultTtlMs;

    this.cache.set(key, {
      productId,
      branchId: branchId ?? null,
      summary,
      inStock: summary.inStock,
      version,
      cachedAt: now,
      expiresAt: now + effectiveTtl,
    });
  }

  /**
   * Invalida las entradas de cache para un producto específico ante eventos de inventario
   * (consumo, reserva, liberación o ajuste).
   * BE-FIX-FAV-09: Descarta eventos atrasados o desordenados verificando timestamp y versión.
   *
   * @param productId Identificador del producto afectado
   * @param branchId Identificador de sucursal opcional
   * @param eventTimestamp Timestamp (epoch ms) de ocurrencia del evento
   * @param eventVersion Versión monótona del evento
   * @returns true si se invalidó con éxito, false si el evento fue descartado por atrasado
   */
  invalidate(
    productId: string,
    branchId?: string | null,
    eventTimestamp?: number,
    eventVersion?: number,
  ): boolean {
    if (!productId) return false;

    // Buscar todas las claves correspondientes a este producto
    const matchingKeys: string[] = [];
    for (const [key, entry] of this.cache.entries()) {
      if (entry.productId === productId) {
        if (
          !branchId ||
          entry.branchId === branchId ||
          entry.branchId === null
        ) {
          matchingKeys.push(key);
        }
      }
    }

    if (matchingKeys.length === 0) {
      return true; // No había entradas cacheadas
    }

    // Validación contra eventos atrasados (Step 06)
    for (const key of matchingKeys) {
      const entry = this.cache.get(key);
      if (entry) {
        if (
          eventTimestamp !== undefined &&
          entry.cachedAt > eventTimestamp &&
          (eventVersion === undefined || entry.version >= eventVersion)
        ) {
          this.staleEventsRejected++;
          this.logger.debug(
            `[FavoritesCache] Evento atrasado descartado para productId=${productId}. EventTs=${eventTimestamp} < CachedAt=${entry.cachedAt}`,
          );
          return false;
        }
      }
    }

    // Invalidar entradas
    for (const key of matchingKeys) {
      this.cache.delete(key);
      this.invalidations++;
    }

    this.logger.log(
      `[FavoritesCache] Cache invalidado para productId=${productId} (${matchingKeys.length} entradas purgadas)`,
    );
    return true;
  }

  /**
   * Invalida completamente todo el cache de favoritos.
   */
  invalidateAll(): void {
    const size = this.cache.size;
    this.cache.clear();
    this.invalidations += size;
    this.logger.log(
      `[FavoritesCache] Cache purgado completamente (${size} entradas eliminadas)`,
    );
  }

  /**
   * Retorna métricas de rendimiento y salud del cache de disponibilidad.
   */
  getStats(): FavoritesCacheStats {
    return {
      hits: this.hits,
      misses: this.misses,
      invalidations: this.invalidations,
      staleEventsRejected: this.staleEventsRejected,
      activeEntries: this.cache.size,
    };
  }

  /**
   * Reinicia contadores y métricas (útil en pruebas).
   */
  reset(): void {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
    this.invalidations = 0;
    this.staleEventsRejected = 0;
  }
}
