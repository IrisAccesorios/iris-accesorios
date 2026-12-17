import { ApiProperty } from '@nestjs/swagger';
import { AboutUsBlockType, AboutUsPageStatus } from '../enums/about-us.enum';
import { ContentAboutUsPage } from '../entities/content-about-us-page.entity';
import { ContentAboutUsBlock } from '../entities/content-about-us-block.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { UrlUtil } from '../../../common/utils/url.util';

export class AboutUsAdminMediaDto {
  @ApiProperty({
    description: 'UUID del asset multimedia asociado',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    description: 'URL pública de acceso a la imagen',
    example: 'https://cdn.example.com/content/assets/about-us-history.webp',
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
    description: 'Texto alternativo para accesibilidad',
    example: 'Fotografía histórica de la fundación de la empresa',
  })
  alt!: string;

  static fromEntity(
    asset: ContentMediaAsset | null | undefined,
  ): AboutUsAdminMediaDto | null {
    if (!asset) return null;
    return {
      id: asset.id,
      publicUrl: UrlUtil.resolveImageUrl(asset.publicUrl) ?? '',
      widthPx: asset.widthPx ?? null,
      heightPx: asset.heightPx ?? null,
      alt: asset.originalName,
    };
  }
}

export class AboutUsBlockAdminResponseDto {
  @ApiProperty({
    description: 'UUID identificador del bloque',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  id!: string;

  @ApiProperty({
    enum: AboutUsBlockType,
    description: 'Tipo de bloque: HISTORY, MISSION o VISION',
    example: AboutUsBlockType.HISTORY,
  })
  type!: AboutUsBlockType;

  @ApiProperty({
    description: 'Texto descriptivo en el snapshot de borrador',
    example: 'Nuestra historia comenzó en 2010...',
    nullable: true,
  })
  draftText!: string | null;

  @ApiProperty({
    type: () => AboutUsAdminMediaDto,
    description:
      'Imagen asociada al snapshot de borrador (sanitizada sin metadatos internos)',
    nullable: true,
  })
  draftImage!: AboutUsAdminMediaDto | null;

  @ApiProperty({
    description: 'Texto descriptivo en el snapshot publicado',
    example: 'Nuestra historia comenzó en 2010...',
    nullable: true,
  })
  publishedText!: string | null;

  @ApiProperty({
    type: () => AboutUsAdminMediaDto,
    description:
      'Imagen asociada al snapshot publicado (sanitizada sin metadatos internos)',
    nullable: true,
  })
  publishedImage!: AboutUsAdminMediaDto | null;

  @ApiProperty({
    description: 'Fecha y hora de última modificación del bloque',
    example: '2026-09-24T18:00:00.000Z',
  })
  updatedAt!: Date;

  static fromEntity(block: ContentAboutUsBlock): AboutUsBlockAdminResponseDto {
    return {
      id: block.id,
      type: block.type,
      draftText: block.draftText ?? null,
      draftImage: AboutUsAdminMediaDto.fromEntity(block.draftImageAsset),
      publishedText: block.publishedText ?? null,
      publishedImage: AboutUsAdminMediaDto.fromEntity(
        block.publishedImageAsset,
      ),
      updatedAt: block.updatedAt,
    };
  }
}

export class AboutUsAdminResponseDto {
  @ApiProperty({
    description: 'UUID de la página singleton Sobre Nosotros',
    example: '550e8400-e29b-41d4-a716-446655440010',
  })
  id!: string;

  @ApiProperty({
    enum: AboutUsPageStatus,
    description: 'Estado general de la página: DRAFT o PUBLISHED',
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
    type: () => [AboutUsBlockAdminResponseDto],
    description:
      'Array con los 3 bloques de contenido (HISTORY, MISSION y VISION)',
  })
  blocks!: AboutUsBlockAdminResponseDto[];

  static fromEntity(page: ContentAboutUsPage): AboutUsAdminResponseDto {
    return {
      id: page.id,
      status: page.status,
      publishedAt: page.publishedAt ?? null,
      createdAt: page.createdAt,
      updatedAt: page.updatedAt,
      blocks: (page.blocks || []).map((b) =>
        AboutUsBlockAdminResponseDto.fromEntity(b),
      ),
    };
  }
}

export class AboutUsEnvelopeDto<T> {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty()
  data!: T;

  @ApiProperty({ example: '2026-09-24T18:30:00.000Z' })
  timestamp!: string;

  static wrap<T>(data: T): AboutUsEnvelopeDto<T> {
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
