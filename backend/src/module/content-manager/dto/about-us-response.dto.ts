import { ApiProperty } from '@nestjs/swagger';
import { AboutUsBlockType, AboutUsPageStatus } from '../enums/about-us.enum';
import { ContentAboutUsPage } from '../entities/content-about-us-page.entity';
import { ContentAboutUsBlock } from '../entities/content-about-us-block.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { UrlUtil } from '../../../common/utils/url.util';

export class AboutUsMediaDto {
  @ApiProperty({
    description: 'UUID del asset multimedia',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    description: 'URL pública accesible del recurso',
    example: 'https://cdn.example.com/content/assets/about-us.webp',
  })
  publicUrl!: string;

  @ApiProperty({
    description: 'Ancho en píxeles',
    example: 1200,
    nullable: true,
  })
  widthPx!: number | null;

  @ApiProperty({
    description: 'Alto en píxeles',
    example: 800,
    nullable: true,
  })
  heightPx!: number | null;

  @ApiProperty({
    description: 'Texto alternativo para accesibilidad',
    example: 'Fotografía histórica de la fundación de la empresa',
  })
  alt!: string;

  @ApiProperty({
    description: 'Nombre original del archivo',
    example: 'historia-fundacion.jpg',
  })
  originalName!: string;

  static fromEntity(
    asset: ContentMediaAsset | null | undefined,
  ): AboutUsMediaDto | null {
    if (!asset) return null;
    return {
      id: asset.id,
      publicUrl: UrlUtil.resolveImageUrl(asset.publicUrl) ?? '',
      widthPx: asset.widthPx ?? null,
      heightPx: asset.heightPx ?? null,
      alt: asset.originalName,
      originalName: asset.originalName,
    };
  }
}

export class AboutUsBlockDto {
  @ApiProperty({
    description: 'UUID del bloque',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  id!: string;

  @ApiProperty({
    enum: AboutUsBlockType,
    description: 'Tipo de bloque (HISTORY, MISSION o VISION)',
    example: AboutUsBlockType.HISTORY,
  })
  type!: AboutUsBlockType;

  @ApiProperty({
    description: 'Texto descriptivo en borrador',
    example: 'Nuestra historia comenzó en 2010...',
    nullable: true,
  })
  draftText!: string | null;

  @ApiProperty({
    description: 'UUID del asset multimedia en borrador',
    example: '550e8400-e29b-41d4-a716-446655440000',
    nullable: true,
  })
  draftImageAssetId!: string | null;

  @ApiProperty({
    type: () => AboutUsMediaDto,
    description: 'Asset multimedia en borrador sanitizado',
    nullable: true,
  })
  draftImageAsset!: AboutUsMediaDto | null;

  @ApiProperty({
    description: 'Texto descriptivo publicado',
    example: 'Nuestra historia comenzó en 2010...',
    nullable: true,
  })
  publishedText!: string | null;

  @ApiProperty({
    description: 'UUID del asset multimedia publicado',
    example: '550e8400-e29b-41d4-a716-446655440000',
    nullable: true,
  })
  publishedImageAssetId!: string | null;

  @ApiProperty({
    type: () => AboutUsMediaDto,
    description: 'Asset multimedia publicado sanitizado',
    nullable: true,
  })
  publishedImageAsset!: AboutUsMediaDto | null;

  @ApiProperty({
    description: 'Fecha de última actualización',
    example: '2026-09-24T18:00:00.000Z',
  })
  updatedAt!: Date;

  static fromEntity(block: ContentAboutUsBlock): AboutUsBlockDto {
    return {
      id: block.id,
      type: block.type,
      draftText: block.draftText ?? null,
      draftImageAssetId: block.draftImageAssetId ?? null,
      draftImageAsset: AboutUsMediaDto.fromEntity(block.draftImageAsset),
      publishedText: block.publishedText ?? null,
      publishedImageAssetId: block.publishedImageAssetId ?? null,
      publishedImageAsset: AboutUsMediaDto.fromEntity(
        block.publishedImageAsset,
      ),
      updatedAt: block.updatedAt,
    };
  }
}

export class AboutUsPageResponseDto {
  @ApiProperty({
    description: 'UUID de la página Sobre Nosotros',
    example: '550e8400-e29b-41d4-a716-446655440010',
  })
  id!: string;

  @ApiProperty({
    enum: AboutUsPageStatus,
    description: 'Estado actual de la página',
    example: AboutUsPageStatus.DRAFT,
  })
  status!: AboutUsPageStatus;

  @ApiProperty({
    description: 'Fecha y hora de publicación en formato ISO',
    example: '2026-09-24T18:00:00.000Z',
    nullable: true,
  })
  publishedAt!: Date | null;

  @ApiProperty({
    description: 'Fecha de creación del registro singleton',
    example: '2026-09-24T18:00:00.000Z',
  })
  createdAt!: Date;

  @ApiProperty({
    description: 'Fecha de última modificación',
    example: '2026-09-24T18:00:00.000Z',
  })
  updatedAt!: Date;

  @ApiProperty({
    type: () => [AboutUsBlockDto],
    description:
      'Lista de los 3 bloques de contenido (HISTORY, MISSION, VISION)',
  })
  blocks!: AboutUsBlockDto[];

  static fromEntity(page: ContentAboutUsPage): AboutUsPageResponseDto {
    return {
      id: page.id,
      status: page.status,
      publishedAt: page.publishedAt ?? null,
      createdAt: page.createdAt,
      updatedAt: page.updatedAt,
      blocks: (page.blocks || []).map((b) => AboutUsBlockDto.fromEntity(b)),
    };
  }
}
