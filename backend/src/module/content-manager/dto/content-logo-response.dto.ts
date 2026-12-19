import { ApiProperty } from '@nestjs/swagger';
import { ContentLogoConfig } from '../entities/content-logo-config.entity';
import { UrlUtil } from '../../../common/utils/url.util';

export class ContentLogoMediaDto {
  @ApiProperty({
    description: 'UUID del asset multimedia asociado',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    description: 'URL pública segura de CDN o almacenamiento',
    example: 'https://cdn.example.com/content/logo/logo-brand.png',
  })
  publicUrl!: string;

  @ApiProperty({
    description: 'Ancho en píxeles del logo (si aplica)',
    example: 300,
    nullable: true,
  })
  widthPx!: number | null;

  @ApiProperty({
    description: 'Alto en píxeles del logo (si aplica)',
    example: 80,
    nullable: true,
  })
  heightPx!: number | null;

  @ApiProperty({
    description: 'Nombre original del archivo cargado',
    example: 'logo-brand-dark.png',
  })
  originalName!: string;

  @ApiProperty({
    description: 'Tipo MIME del archivo (image/png o image/svg+xml)',
    example: 'image/png',
  })
  mimeType!: string;

  @ApiProperty({
    description: 'Extensión normalizada del archivo',
    example: 'png',
  })
  extension!: string;
}

export class ContentLogoAdminResponseDto {
  @ApiProperty({ enum: ['erp', 'store_header', 'store_footer'] })
  placement!: string;
  @ApiProperty({
    description: 'Identificador único de la fila singleton de configuración',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  id!: string;

  @ApiProperty({
    description: 'Clave singleton del logo (siempre 1)',
    example: 1,
  })
  singletonKey!: number;

  @ApiProperty({
    description: 'Identificador del asset multimedia vinculado',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  imageAssetId!: string;

  @ApiProperty({
    description: 'Fecha de creación inicial del registro',
    example: '2026-09-23T20:00:00.000Z',
  })
  createdAt!: string;

  @ApiProperty({
    description: 'Fecha de última actualización o reemplazo',
    example: '2026-09-23T20:30:00.000Z',
  })
  updatedAt!: string;

  @ApiProperty({
    description: 'Metadatos del asset multimedia asociado',
    type: () => ContentLogoMediaDto,
    nullable: true,
  })
  image!: ContentLogoMediaDto | null;

  static fromEntity(logo: ContentLogoConfig): ContentLogoAdminResponseDto {
    const dto = new ContentLogoAdminResponseDto();
    dto.placement = logo.placement || 'store_header';
    dto.id = logo.id;
    dto.singletonKey = logo.singletonKey;
    dto.imageAssetId = logo.imageAssetId;
    dto.createdAt = logo.createdAt
      ? new Date(logo.createdAt).toISOString()
      : new Date().toISOString();
    dto.updatedAt = logo.updatedAt
      ? new Date(logo.updatedAt).toISOString()
      : new Date().toISOString();

    if (logo.imageAsset) {
      dto.image = {
        id: logo.imageAsset.id,
        publicUrl: UrlUtil.resolveImageUrl(logo.imageAsset.publicUrl) ?? '',
        widthPx: logo.imageAsset.widthPx ?? null,
        heightPx: logo.imageAsset.heightPx ?? null,
        originalName: logo.imageAsset.originalName,
        mimeType: logo.imageAsset.mimeType,
        extension: logo.imageAsset.extension,
      };
    } else {
      dto.image = null;
    }

    return dto;
  }
}

export class ContentLogoPublicResponseDto {
  @ApiProperty({ enum: ['erp', 'store_header', 'store_footer'] })
  placement!: string;

  @ApiProperty({
    description: 'Si hay un logo explícito para la ubicación solicitada',
  })
  configured!: boolean;

  @ApiProperty({
    nullable: true,
    description:
      'Ubicación usada como respaldo; local para el logo ERP predeterminado',
  })
  fallbackFrom!: string | null;
  @ApiProperty({
    description:
      'URL pública de CDN o almacenamiento para renderizar el logo en el storefront',
    example: 'https://cdn.example.com/content/logo/logo-brand.png',
  })
  publicUrl!: string | null;

  @ApiProperty({
    description: 'Ancho en píxeles del logo (si aplica)',
    example: 300,
    nullable: true,
  })
  widthPx!: number | null;

  @ApiProperty({
    description: 'Alto en píxeles del logo (si aplica)',
    example: 80,
    nullable: true,
  })
  heightPx!: number | null;

  @ApiProperty({
    description: 'Tipo MIME de la imagen del logo',
    example: 'image/png',
  })
  mimeType!: string;

  @ApiProperty({
    description: 'Extensión normalizada del archivo',
    example: 'png',
  })
  extension!: string;

  static fromEntity(logo: ContentLogoConfig): ContentLogoPublicResponseDto {
    const asset = logo.imageAsset;
    const dto = new ContentLogoPublicResponseDto();
    dto.placement = logo.placement || 'store_header';
    dto.configured = true;
    dto.fallbackFrom = null;
    dto.publicUrl = UrlUtil.resolveImageUrl(asset?.publicUrl) ?? '';
    dto.widthPx = asset?.widthPx ?? null;
    dto.heightPx = asset?.heightPx ?? null;
    dto.mimeType = asset?.mimeType ?? '';
    dto.extension = asset?.extension ?? '';
    return dto;
  }

  static fromResolved(state: {
    placement: string;
    configured: boolean;
    fallbackFrom: string | null;
    logo: ContentLogoConfig | null;
  }): ContentLogoPublicResponseDto {
    const dto = state.logo
      ? ContentLogoPublicResponseDto.fromEntity(state.logo)
      : new ContentLogoPublicResponseDto();
    dto.placement = state.placement;
    dto.configured = state.configured;
    dto.fallbackFrom = state.fallbackFrom;
    if (!state.logo) {
      dto.publicUrl = null;
      dto.widthPx = null;
      dto.heightPx = null;
      dto.mimeType = '';
      dto.extension = '';
    }
    return dto;
  }
}

export class ContentLogoEnvelopeDto<T> {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty()
  data!: T;

  @ApiProperty({ example: '2026-09-23T20:30:00.000Z' })
  timestamp!: string;

  static wrap<T>(data: T): ContentLogoEnvelopeDto<T> {
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
