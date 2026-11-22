import { PublicHeroBannerResponseDto } from './public-hero-banner-response.dto';
import { ContentHeroBanner } from '../entities/content-hero-banner.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';

describe('PublicHeroBannerResponseDto (*.spec.ts)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, APP_BASE_URL: 'https://iris.example.com' };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  const createMockAsset = (
    id: string,
    publicUrl: string,
    originalName = 'test-image.webp',
  ): ContentMediaAsset =>
    ({
      id,
      publicUrl,
      originalName,
      widthPx: 1920,
      heightPx: 1080,
      storageKey: `private/key/${id}.webp`,
      checksumSha256: 'sha256-hash-value',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    }) as unknown as ContentMediaAsset;

  it('debe mapear correctamente un banner con imagen de escritorio y móvil distintas', () => {
    const banner = {
      id: '550e8400-e29b-41d4-a716-446655440001',
      link: '/ofertas',
      position: 1,
      isActive: true,
      imageAssetId: 'asset-desk-1',
      imageAsset: createMockAsset('asset-desk-1', '/uploads/banners/desk.webp'),
      mobileImageAssetId: 'asset-mob-1',
      mobileImageAsset: createMockAsset(
        'asset-mob-1',
        '/uploads/banners/mob.webp',
      ),
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    } as ContentHeroBanner;

    const dto = PublicHeroBannerResponseDto.fromEntity(banner);

    expect(dto.id).toBe('550e8400-e29b-41d4-a716-446655440001');
    expect(dto.link).toBe('/ofertas');
    expect(dto.position).toBe(1);
    expect(dto.desktopImageUrl).toBe(
      'https://iris.example.com/uploads/banners/desk.webp',
    );
    expect(dto.mobileImageUrl).toBe(
      'https://iris.example.com/uploads/banners/mob.webp',
    );
    expect(dto.image).toEqual({
      publicUrl: 'https://iris.example.com/uploads/banners/desk.webp',
      widthPx: 1920,
      heightPx: 1080,
      alt: 'test-image.webp',
    });
  });

  it('debe hacer fallback de mobileImageUrl a desktopImageUrl cuando no existe variante móvil', () => {
    const banner = {
      id: '550e8400-e29b-41d4-a716-446655440002',
      link: null,
      position: 2,
      isActive: true,
      imageAssetId: 'asset-desk-2',
      imageAsset: createMockAsset(
        'asset-desk-2',
        'https://cdn.example.com/promo.webp',
        'Promo Banner',
      ),
      mobileImageAssetId: null,
      mobileImageAsset: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    } as ContentHeroBanner;

    const dto = PublicHeroBannerResponseDto.fromEntity(banner);

    expect(dto.desktopImageUrl).toBe('https://cdn.example.com/promo.webp');
    expect(dto.mobileImageUrl).toBe('https://cdn.example.com/promo.webp');
    expect(dto.image?.publicUrl).toBe('https://cdn.example.com/promo.webp');
  });

  it('debe garantizar ausencia estricta de storageKey, campos de auditoría y claves internas', () => {
    const banner = {
      id: '550e8400-e29b-41d4-a716-446655440003',
      link: '/productos',
      position: 3,
      isActive: true,
      imageAssetId: 'asset-desk-3',
      imageAsset: createMockAsset('asset-desk-3', '/uploads/desk.png'),
      mobileImageAssetId: null,
      mobileImageAsset: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    } as ContentHeroBanner;

    const dto = PublicHeroBannerResponseDto.fromEntity(banner);

    expect((dto as any).storageKey).toBeUndefined();
    expect((dto as any).checksumSha256).toBeUndefined();
    expect((dto as any).createdAt).toBeUndefined();
    expect((dto as any).updatedAt).toBeUndefined();
    expect((dto as any).deletedAt).toBeUndefined();
    expect((dto as any).imageAssetId).toBeUndefined();
    expect((dto as any).mobileImageAssetId).toBeUndefined();
    expect((dto as any).isActive).toBeUndefined();
    expect((dto.image as any)?.storageKey).toBeUndefined();
  });

  it('debe retornar image como null si imageAsset no está presente', () => {
    const banner = {
      id: '550e8400-e29b-41d4-a716-446655440004',
      link: null,
      position: 1,
      isActive: true,
      imageAssetId: 'missing-asset',
      imageAsset: null as any,
      mobileImageAssetId: null,
      mobileImageAsset: null,
    } as ContentHeroBanner;

    const dto = PublicHeroBannerResponseDto.fromEntity(banner);

    expect(dto.image).toBeNull();
    expect(dto.desktopImageUrl).toBe('');
    expect(dto.mobileImageUrl).toBe('');
  });
});
