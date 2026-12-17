import { ApiProperty } from '@nestjs/swagger';
import { ContentHeroBanner } from '../entities/content-hero-banner.entity';
import { UrlUtil } from '../../../common/utils/url.util';

export class PublicHeroBannerMediaDto {
  @ApiProperty({
    description:
      'URL pública de CDN para renderizar la imagen en el storefront',
    example: 'https://cdn.example.com/content/hero-banners/hero-promo.webp',
  })
  publicUrl!: string;

  @ApiProperty({
    description: 'Ancho intrínseco en píxeles de la imagen',
    example: 1920,
    nullable: true,
  })
  widthPx!: number | null;

  @ApiProperty({
    description: 'Alto intrínseco en píxeles de la imagen',
    example: 1080,
    nullable: true,
  })
  heightPx!: number | null;

  @ApiProperty({
    description: 'Texto descriptivo accesible de la imagen (alt text)',
    example: 'banner-navidad-2026.png',
  })
  alt!: string;
}

export class PublicHeroBannerResponseDto {
  @ApiProperty({
    description: 'Identificador único del hero banner',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  id!: string;

  @ApiProperty({
    description: 'Enlace o ruta de navegación interna/externa',
    example: '/catalogo/ofertas',
    nullable: true,
  })
  link!: string | null;

  @ApiProperty({
    description: 'Posición ordinal en el carrusel público (1..N)',
    example: 1,
    minimum: 1,
    maximum: 3,
  })
  position!: number;

  @ApiProperty({
    type: () => PublicHeroBannerMediaDto,
    description: 'Metadatos públicos sanitizados de la imagen asociada',
  })
  image!: PublicHeroBannerMediaDto | null;

  @ApiProperty({ description: 'URL de banner para escritorio' })
  desktopImageUrl!: string;

  @ApiProperty({
    description: 'URL móvil; usa imagen de escritorio si no hay variante móvil',
  })
  mobileImageUrl!: string;

  /**
   * Mapea y sanitiza la entidad ContentHeroBanner para la API pública.
   * Oculta estrictamente: storageKey, checksums, timestamps (createdAt, updatedAt, deletedAt),
   * IDs de auditoría y rutas físicas internas.
   */
  static fromEntity(banner: ContentHeroBanner): PublicHeroBannerResponseDto {
    const dto = new PublicHeroBannerResponseDto();
    dto.id = banner.id;
    dto.link = banner.link ?? null;
    dto.position = banner.position;

    const desktopRaw =
      banner.imageAsset?.publicUrl || (banner.imageAsset as any)?.url;
    const mobileRaw =
      banner.mobileImageAsset?.publicUrl ||
      (banner.mobileImageAsset as any)?.url;

    dto.desktopImageUrl = UrlUtil.resolveImageUrl(desktopRaw) ?? '';
    dto.mobileImageUrl =
      UrlUtil.resolveImageUrl(mobileRaw) || dto.desktopImageUrl;

    if (banner.imageAsset) {
      dto.image = {
        publicUrl: dto.desktopImageUrl,
        widthPx: banner.imageAsset.widthPx ?? null,
        heightPx: banner.imageAsset.heightPx ?? null,
        alt: banner.imageAsset.originalName || 'Hero banner',
      };
    } else {
      dto.image = null;
    }

    return dto;
  }
}
