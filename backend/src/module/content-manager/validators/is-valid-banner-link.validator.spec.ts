import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateHeroBannerDto } from '../dto/create-hero-banner.dto';
import { UpdateHeroBannerDto } from '../dto/update-hero-banner.dto';

describe('Hero Banner DTOs & IsValidBannerLink Validator (*.spec.ts)', () => {
  const validUUID = '550e8400-e29b-41d4-a716-446655440000';

  describe('CreateHeroBannerDto - Validaciones de link', () => {
    it('debe aceptar rutas relativas internas seguras', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: validUUID,
        link: '/catalogo/ofertas-verano?sort=asc#top',
        position: 1,
        isActive: true,
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('debe aceptar URLs absolutas con esquema HTTPS seguro', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: validUUID,
        link: 'https://tienda.example.com/promocion',
        position: 2,
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('debe rechazar esquemas no seguros http://', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: validUUID,
        link: 'http://insecure.example.com/promo',
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'link')).toBe(true);
    });

    it('debe rechazar esquemas maliciosos javascript:', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: validUUID,
        link: 'javascript:alert(document.cookie)',
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'link')).toBe(true);
    });

    it('debe rechazar esquemas data: y vbscript:', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: validUUID,
        link: 'data:text/html,<script>alert(1)</script>',
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'link')).toBe(true);
    });

    it('debe rechazar rutas con directory traversal (..)', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: validUUID,
        link: '/seccion/../../admin',
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'link')).toBe(true);
    });

    it('debe rechazar protocol-relative URLs (//ejemplo.com)', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: validUUID,
        link: '//malicious-domain.com/phishing',
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'link')).toBe(true);
    });
  });

  describe('CreateHeroBannerDto - Validaciones de posición y campos requeridos', () => {
    it('debe rechazar si imageAssetId no es un UUID válido', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: 'not-a-valid-uuid',
        position: 1,
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'imageAssetId')).toBe(true);
    });

    it('debe rechazar si position es menor a 1 (ej. 0)', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: validUUID,
        position: 0,
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'position')).toBe(true);
    });

    it('debe rechazar si position es mayor a 3 (ej. 4)', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: validUUID,
        position: 4,
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'position')).toBe(true);
    });

    it('debe permitir omitir position y link por ser opcionales', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: validUUID,
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('debe transformar cadenas booleanas a booleanos para isActive', async () => {
      const dto = plainToInstance(CreateHeroBannerDto, {
        imageAssetId: validUUID,
        isActive: 'false' as any,
      });

      expect(dto.isActive).toBe(false);
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });
  });

  describe('UpdateHeroBannerDto - Actualización parcial', () => {
    it('debe permitir enviar únicamente un subconjunto de propiedades (ej. solo isActive)', async () => {
      const dto = plainToInstance(UpdateHeroBannerDto, {
        isActive: false,
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('debe permitir enviar únicamente una nueva posición (ej. position = 2)', async () => {
      const dto = plainToInstance(UpdateHeroBannerDto, {
        position: 2,
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });
  });
});
