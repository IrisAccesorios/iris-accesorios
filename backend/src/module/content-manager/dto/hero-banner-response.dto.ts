import { ApiProperty } from '@nestjs/swagger';
import { ContentHeroBanner } from '../entities/content-hero-banner.entity';
import { UrlUtil } from '../../../common/utils/url.util';

export class HeroBannerMediaDto {
  @ApiProperty({
    description: 'UUID del asset multimedia asociado',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    description: 'URL pública segura de acceso a la imagen',
    example: 'https://cdn.example.com/content/assets/hero-banner-1.webp',
  })
  publicUrl!: string;

  @ApiProperty({
    description: 'Ancho en píxeles de la imagen',
    example: 1920,
    nullable: true,
  })
  widthPx!: number | null;

  @ApiProperty({
    description: 'Alto en píxeles de la imagen',
    example: 1080,
    nullable: true,
  })
  heightPx!: number | null;

  @ApiProperty({
    description: 'Nombre descriptivo o texto alternativo original del archivo',
    example: 'banner-navidad-2026.png',
  })
  originalName!: string;

  @ApiProperty({
    description: 'Tipo MIME de la imagen',
    example: 'image/webp',
  })
  mimeType!: string;
}

export class HeroBannerResponseDto {
  @ApiProperty({
    description: 'UUID del hero banner',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  id!: string;

  @ApiProperty({
    description: 'UUID del asset multimedia referenciado',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  imageAssetId!: string;

  @ApiProperty({
    nullable: true,
    description: 'Asset móvil propio, si fue configurado',
  })
  mobileImageAssetId!: string | null;

  @ApiProperty({ description: 'URL de la imagen desktop' })
  desktopImageUrl!: string;

  @ApiProperty({ description: 'URL móvil efectiva; usa desktop como fallback' })
  mobileImageUrl!: string;

  @ApiProperty({
    description: 'Enlace o ruta de redirección al hacer clic',
    example: '/catalogo/ofertas',
    nullable: true,
  })
  link!: string | null;

  @ApiProperty({
    description: 'Posición ordinal en el carrusel',
    example: 1,
    minimum: 1,
    maximum: 3,
  })
  position!: number;

  @ApiProperty({
    description: 'Indicador de si el banner está activo',
    example: true,
  })
  isActive!: boolean;

  @ApiProperty({
    description: 'Fecha de creación en formato ISO',
    example: '2026-09-23T18:00:00.000Z',
  })
  createdAt!: string;

  @ApiProperty({
    description: 'Fecha de última actualización en formato ISO',
    example: '2026-09-23T18:30:00.000Z',
  })
  updatedAt!: string;

  @ApiProperty({
    type: () => HeroBannerMediaDto,
    nullable: true,
    description:
      'Detalle público de la imagen asociada (omitiendo storageKey y rutas internas)',
  })
  image!: HeroBannerMediaDto | null;

  @ApiProperty({ type: () => HeroBannerMediaDto, nullable: true })
  mobileImage!: HeroBannerMediaDto | null;

  /**
   * Mapea de forma segura una entidad ContentHeroBanner a su DTO de respuesta pública.
   * Filtra estrictamente `storageKey`, rutas en sistema de archivos y metadatos sensibles.
   */
  static fromEntity(banner: ContentHeroBanner): HeroBannerResponseDto {
    const dto = new HeroBannerResponseDto();
    dto.id = banner.id;
    dto.imageAssetId = banner.imageAssetId;
    dto.mobileImageAssetId = banner.mobileImageAssetId ?? null;
    dto.desktopImageUrl =
      UrlUtil.resolveImageUrl(banner.imageAsset?.publicUrl) ?? '';
    dto.mobileImageUrl =
      UrlUtil.resolveImageUrl(banner.mobileImageAsset?.publicUrl) ||
      dto.desktopImageUrl;
    dto.link = banner.link ?? null;
    dto.position = banner.position;
    dto.isActive = banner.isActive;
    dto.createdAt = banner.createdAt
      ? new Date(banner.createdAt).toISOString()
      : new Date().toISOString();
    dto.updatedAt = banner.updatedAt
      ? new Date(banner.updatedAt).toISOString()
      : new Date().toISOString();

    if (banner.imageAsset) {
      dto.image = {
        id: banner.imageAsset.id,
        publicUrl: dto.desktopImageUrl,
        widthPx: banner.imageAsset.widthPx ?? null,
        heightPx: banner.imageAsset.heightPx ?? null,
        originalName: banner.imageAsset.originalName,
        mimeType: banner.imageAsset.mimeType,
      };
    } else {
      dto.image = null;
    }

    dto.mobileImage = banner.mobileImageAsset
      ? {
          id: banner.mobileImageAsset.id,
          publicUrl: dto.mobileImageUrl,
          widthPx: banner.mobileImageAsset.widthPx ?? null,
          heightPx: banner.mobileImageAsset.heightPx ?? null,
          originalName: banner.mobileImageAsset.originalName,
          mimeType: banner.mobileImageAsset.mimeType,
        }
      : null;

    return dto;
  }
}

export class HeroBannerEnvelopeDto<T> {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty()
  data!: T;

  @ApiProperty({ example: '2026-09-23T18:30:00.000Z' })
  timestamp!: string;

  static wrap<T>(data: T): HeroBannerEnvelopeDto<T> {
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
