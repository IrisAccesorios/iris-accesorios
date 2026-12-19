import { ApiProperty } from '@nestjs/swagger';
import { AboutUsBlockType } from '../enums/about-us.enum';
import { ContentAboutUsBlock } from '../entities/content-about-us-block.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { UrlUtil } from '../../../common/utils/url.util';

export class PublicAboutUsMediaDto {
  @ApiProperty({
    description: 'Identificador único del asset multimedia',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    description: 'URL pública accesible de la imagen en CDN o almacenamiento',
    example: 'https://cdn.example.com/content/about-us/history.webp',
  })
  publicUrl!: string;

  @ApiProperty({
    description: 'Ancho en píxeles de la imagen',
    example: 1200,
    nullable: true,
  })
  widthPx!: number | null;

  @ApiProperty({
    description: 'Alto en píxeles de la imagen',
    example: 800,
    nullable: true,
  })
  heightPx!: number | null;

  @ApiProperty({
    description: 'Texto descriptivo accesible de la imagen (alt text)',
    example: 'Fotografía de la fundación de la empresa',
  })
  alt!: string;

  static fromEntity(
    asset: ContentMediaAsset | null | undefined,
  ): PublicAboutUsMediaDto | null {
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

export class PublicAboutUsBlockResponseDto {
  @ApiProperty({
    enum: AboutUsBlockType,
    description: 'Tipo de bloque: HISTORY, MISSION o VISION',
    example: AboutUsBlockType.HISTORY,
  })
  type!: AboutUsBlockType;

  @ApiProperty({
    description: 'Contenido textual publicado del bloque',
    example: 'Nuestra empresa fue fundada en 2010 con la misión de innovar...',
    nullable: true,
  })
  text!: string;

  @ApiProperty({
    type: () => PublicAboutUsMediaDto,
    description:
      'Imagen publicada asociada (sanitizada sin rutas internas ni metadatos de almacenamiento)',
    nullable: true,
  })
  image!: PublicAboutUsMediaDto | null;

  static fromEntity(block: ContentAboutUsBlock): PublicAboutUsBlockResponseDto {
    const dto = new PublicAboutUsBlockResponseDto();
    dto.type = block.type;
    dto.text = block.publishedText ?? '';
    dto.image = PublicAboutUsMediaDto.fromEntity(block.publishedImageAsset);
    return dto;
  }
}
