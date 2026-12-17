import { UrlUtil } from './url.util';

describe('UrlUtil (*.spec.ts)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('getBaseUrl', () => {
    it('debe priorizar APP_BASE_URL y retornar solo el origen sin subrutas ni barra final', () => {
      process.env.APP_BASE_URL = 'https://api.iris.com/api/v1/';
      expect(UrlUtil.getBaseUrl()).toBe('https://api.iris.com');
    });

    it('debe utilizar RENDER_EXTERNAL_HOSTNAME si APP_BASE_URL está ausente', () => {
      delete process.env.APP_BASE_URL;
      delete process.env.APP_URL;
      delete process.env.RENDER_EXTERNAL_URL;
      process.env.RENDER_EXTERNAL_HOSTNAME =
        'iris-accesorios-backend.onrender.com';

      expect(UrlUtil.getBaseUrl()).toBe(
        'https://iris-accesorios-backend.onrender.com',
      );
    });

    it('debe hacer fallback a http://localhost:3000 si no hay variables de entorno configuradas', () => {
      delete process.env.APP_BASE_URL;
      delete process.env.APP_URL;
      delete process.env.RENDER_EXTERNAL_URL;
      delete process.env.RENDER_EXTERNAL_HOSTNAME;
      delete process.env.HOST;

      expect(UrlUtil.getBaseUrl()).toBe('http://localhost:3000');
    });
  });

  describe('resolveImageUrl', () => {
    it('debe retornar null cuando la URL es nula, indefinida o vacía', () => {
      expect(UrlUtil.resolveImageUrl(null)).toBeNull();
      expect(UrlUtil.resolveImageUrl(undefined)).toBeNull();
      expect(UrlUtil.resolveImageUrl('')).toBeNull();
      expect(UrlUtil.resolveImageUrl('   ')).toBeNull();
    });

    it('debe transformar rutas relativas con barra inicial en URLs absolutas', () => {
      process.env.APP_BASE_URL = 'https://api.iris.com';
      expect(UrlUtil.resolveImageUrl('/uploads/products/item.webp')).toBe(
        'https://api.iris.com/uploads/products/item.webp',
      );
    });

    it('debe transformar rutas relativas sin barra inicial en URLs absolutas', () => {
      process.env.APP_BASE_URL = 'https://api.iris.com';
      expect(UrlUtil.resolveImageUrl('uploads/content/banner.webp')).toBe(
        'https://api.iris.com/uploads/content/banner.webp',
      );
    });

    it('debe reescribir URLs de /uploads que apunten a localhost al dominio de Render configurado', () => {
      process.env.APP_BASE_URL = 'https://iris-backend.onrender.com';
      const localUrl = 'http://localhost:3000/uploads/hero1.webp';

      expect(UrlUtil.resolveImageUrl(localUrl)).toBe(
        'https://iris-backend.onrender.com/uploads/hero1.webp',
      );
    });

    it('debe conservar URLs absolutas de CDN externos sin modificarlas', () => {
      process.env.APP_BASE_URL = 'https://api.iris.com';
      const cdnUrl = 'https://cdn.example.com/images/hero-desktop.webp';

      expect(UrlUtil.resolveImageUrl(cdnUrl)).toBe(cdnUrl);
    });
  });
});
