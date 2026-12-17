import { FavoritesAvailabilityCacheService } from './favorites-availability-cache.service';
import { FavoriteProductSummaryDto } from '../dto/favorite-response.dto';

describe('FavoritesAvailabilityCacheService', () => {
  let service: FavoritesAvailabilityCacheService;

  const mockSummary = (
    productId: string,
    inStock = true,
    status = 'IN_STOCK',
  ): FavoriteProductSummaryDto =>
    ({
      id: productId,
      name: 'Camisa Oxford Test',
      slug: 'camisa-oxford-test',
      basePrice: 25.0,
      salePrice: 25.0,
      hasDiscount: false,
      discountPercentage: null,
      imageUrl: null,
      categoryName: 'Ropa',
      availabilityStatus: status,
      inStock,
      isDeactivated: false,
      variants: [],
      selectedBranchId: null,
      availableInOtherBranches: false,
    }) as any;

  beforeEach(() => {
    service = new FavoritesAvailabilityCacheService();
  });

  describe('Lectura y Escritura Básica (Fast-path)', () => {
    it('debe almacenar y recuperar exitosamente una proyección en cache para producto global', () => {
      const summary = mockSummary('prod-1', true);
      service.set('prod-1', null, summary);

      const cached = service.get('prod-1', null);
      expect(cached).toBeDefined();
      expect(cached?.id).toBe('prod-1');
      expect(cached?.inStock).toBe(true);

      const stats = service.getStats();
      expect(stats.hits).toBe(1);
      expect(stats.misses).toBe(0);
      expect(stats.activeEntries).toBe(1);
    });

    it('debe almacenar proyecciones aisladas por sucursal para un mismo producto', () => {
      const summaryGlobal = mockSummary('prod-1', true);
      const summaryBranchA = mockSummary('prod-1', false, 'OUT_OF_STOCK');

      service.set('prod-1', null, summaryGlobal);
      service.set('prod-1', 'branch-A', summaryBranchA);

      expect(service.get('prod-1', null)?.inStock).toBe(true);
      expect(service.get('prod-1', 'branch-A')?.inStock).toBe(false);
      expect(service.getStats().activeEntries).toBe(2);
    });

    it('debe retornar null en ausencia del recurso (Cache Miss) y contabilizar el miss', () => {
      const cached = service.get('prod-inexistente', null);
      expect(cached).toBeNull();
      expect(service.getStats().misses).toBe(1);
    });

    it('debe manejar entradas inválidas (productId nulo o vacío) retornando null sin arrojar excepciones', () => {
      expect(service.get('', null)).toBeNull();
      expect(service.get(null as any, null)).toBeNull();
      expect(() => service.set('', null, null as any)).not.toThrow();
    });

    it('debe purgar la entrada y retornar null cuando el TTL ha expirado', () => {
      const summary = mockSummary('prod-ttl', true);
      // TTL de -10ms (ya expirado)
      service.set('prod-ttl', null, summary, 1, -10);

      const cached = service.get('prod-ttl', null);
      expect(cached).toBeNull();
      expect(service.getStats().misses).toBe(1);
      expect(service.getStats().activeEntries).toBe(0);
    });
  });

  describe('Invalidación de Cache ante Eventos de Inventario', () => {
    it('debe invalidar todas las entradas de sucursales asociadas al producto tras un evento de stock', () => {
      service.set('prod-1', null, mockSummary('prod-1', true));
      service.set('prod-1', 'branch-A', mockSummary('prod-1', true));
      service.set('prod-2', null, mockSummary('prod-2', true));

      const invalidated = service.invalidate('prod-1');
      expect(invalidated).toBe(true);

      expect(service.get('prod-1', null)).toBeNull();
      expect(service.get('prod-1', 'branch-A')).toBeNull();
      // prod-2 debe permanecer intacto
      expect(service.get('prod-2', null)).toBeDefined();

      const stats = service.getStats();
      expect(stats.invalidations).toBe(2);
      expect(stats.activeEntries).toBe(1);
    });

    it('debe invalidar de manera idempotente si la entrada no existía en cache', () => {
      const result = service.invalidate('prod-inexistente');
      expect(result).toBe(true);
      expect(service.getStats().invalidations).toBe(0);
    });

    it('debe purgar completamente el cache con invalidateAll()', () => {
      service.set('prod-1', null, mockSummary('prod-1', true));
      service.set('prod-2', null, mockSummary('prod-2', true));

      service.invalidateAll();
      expect(service.get('prod-1', null)).toBeNull();
      expect(service.get('prod-2', null)).toBeNull();
      expect(service.getStats().activeEntries).toBe(0);
    });
  });

  describe('Prevención de Eventos Atrasados o Desordenados (Step 06)', () => {
    it('debe descartar un evento de invalidación con timestamp anterior a la fecha en que se cacheó el producto', () => {
      const summary = mockSummary('prod-time', true);
      service.set('prod-time', null, summary, 1);

      // Simular un evento atrasado ocurrido 5 segundos antes
      const staleTimestamp = Date.now() - 5000;
      const invalidated = service.invalidate('prod-time', null, staleTimestamp);

      // Debe rechazar la invalidación
      expect(invalidated).toBe(false);
      // El cache debe permanecer activo y válido
      expect(service.get('prod-time', null)).toBeDefined();

      const stats = service.getStats();
      expect(stats.staleEventsRejected).toBe(1);
      expect(stats.invalidations).toBe(0);
    });

    it('debe aplicar la invalidación cuando el timestamp del evento es más reciente que el cachedAt', () => {
      const summary = mockSummary('prod-fresh', true);
      service.set('prod-fresh', null, summary, 1);

      // Simular un evento ocurrido en el presente o futuro
      const freshTimestamp = Date.now() + 1000;
      const invalidated = service.invalidate(
        'prod-fresh',
        null,
        freshTimestamp,
      );

      expect(invalidated).toBe(true);
      expect(service.get('prod-fresh', null)).toBeNull();
      expect(service.getStats().invalidations).toBe(1);
      expect(service.getStats().staleEventsRejected).toBe(0);
    });
  });
});
