import {
  HomeProductCardResponseDto,
  HomeProductCardEnvelopeDto,
} from './home-product-card-response.dto';

describe('HomeProductCardResponseDto (*.spec.ts)', () => {
  it('debe estructurar correctamente una tarjeta de producto con proyección mínima para frontend', () => {
    const card: HomeProductCardResponseDto = {
      id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      name: 'Monitor Gamer 27" QHD 165Hz',
      slug: 'monitor-gamer-27-qhd-165hz',
      price: 349.99,
      originalPrice: 429.99,
      discountPercentage: 19,
      mainImageUrl:
        'https://cdn.enterprise.com/media/products/monitor-gamer.webp',
      badge: '-19%',
    };

    expect(card.id).toBe('a1b2c3d4-e5f6-7890-abcd-ef1234567890');
    expect(card.name).toBe('Monitor Gamer 27" QHD 165Hz');
    expect(card.slug).toBe('monitor-gamer-27-qhd-165hz');
    expect(card.price).toBe(349.99);
    expect(card.originalPrice).toBe(429.99);
    expect(card.discountPercentage).toBe(19);
    expect(card.mainImageUrl).toContain('monitor-gamer.webp');
    expect(card.badge).toBe('-19%');
  });

  it('debe permitir campos nulos para productos sin oferta ni badge (precio base)', () => {
    const card: HomeProductCardResponseDto = {
      id: 'b2c3d4e5-f6a7-8901-bcde-f12345678901',
      name: 'Teclado Mecánico RGB',
      slug: 'teclado-mecanico-rgb',
      price: 89.99,
      originalPrice: null,
      discountPercentage: null,
      mainImageUrl: null,
      badge: null,
    };

    expect(card.originalPrice).toBeNull();
    expect(card.discountPercentage).toBeNull();
    expect(card.mainImageUrl).toBeNull();
    expect(card.badge).toBeNull();
  });

  describe('Subtarea 14: Manejo de respuestas vacías con envelope estándar', () => {
    it('debe envolver un arreglo vacío [] con HTTP 200 en HomeProductCardEnvelopeDto', () => {
      const emptyShowcase: HomeProductCardResponseDto[] = [];
      const envelope = HomeProductCardEnvelopeDto.wrap(emptyShowcase);

      expect(envelope.success).toBe(true);
      expect(envelope.data).toEqual([]);
      expect(Array.isArray(envelope.data)).toBe(true);
      expect(envelope.data).toHaveLength(0);
      expect(envelope.timestamp).toBeDefined();
      expect(new Date(envelope.timestamp).getTime()).not.toBeNaN();
    });

    it('debe envolver un arreglo de tarjetas de producto correctamente', () => {
      const cards: HomeProductCardResponseDto[] = [
        {
          id: 'card-1',
          name: 'Producto 1',
          slug: 'producto-1',
          price: 100,
          originalPrice: null,
          discountPercentage: null,
          mainImageUrl: null,
          badge: 'NUEVO',
        },
      ];

      const envelope = HomeProductCardEnvelopeDto.wrap(cards);

      expect(envelope.success).toBe(true);
      expect(envelope.data).toHaveLength(1);
      expect(envelope.data[0].id).toBe('card-1');
      expect(envelope.timestamp).toBeDefined();
    });
  });
});
