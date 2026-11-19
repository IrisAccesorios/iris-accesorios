import { NotFoundException } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { AboutUsBlockType, AboutUsPageStatus } from '../enums/about-us.enum';
import { ContentAboutUsPage } from '../entities/content-about-us-page.entity';
import { PublicAboutUsBlockResponseDto } from './public-about-us-block-response.dto';

const DETERMINISTIC_BLOCK_ORDER: Record<AboutUsBlockType, number> = {
  [AboutUsBlockType.HISTORY]: 1,
  [AboutUsBlockType.MISSION]: 2,
  [AboutUsBlockType.VISION]: 3,
};

export class PublicAboutUsResponseDto {
  @ApiProperty({
    description: 'Fecha y hora de publicación pública de la página',
    example: '2026-09-24T18:00:00.000Z',
  })
  publishedAt!: Date;

  @ApiProperty({
    type: () => [PublicAboutUsBlockResponseDto],
    description:
      'Lista ordenada de forma determinista con los 3 bloques de Sobre Nosotros (HISTORY, MISSION, VISION)',
  })
  blocks!: PublicAboutUsBlockResponseDto[];

  static fromEntity(page: ContentAboutUsPage): PublicAboutUsResponseDto {
    if (page.status !== AboutUsPageStatus.PUBLISHED || !page.publishedAt) {
      throw new NotFoundException(
        'La página de Sobre Nosotros aún no ha sido publicada',
      );
    }

    const sortedBlocks = [...(page.blocks || [])].sort((a, b) => {
      const orderA = DETERMINISTIC_BLOCK_ORDER[a.type] ?? 99;
      const orderB = DETERMINISTIC_BLOCK_ORDER[b.type] ?? 99;
      return orderA - orderB;
    });

    const dto = new PublicAboutUsResponseDto();
    dto.publishedAt = page.publishedAt;
    dto.blocks = sortedBlocks.map((block) =>
      PublicAboutUsBlockResponseDto.fromEntity(block),
    );
    return dto;
  }
}

export class PublicAboutUsEnvelopeDto<T> {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty()
  data!: T;

  @ApiProperty({ example: '2026-09-24T18:00:00.000Z' })
  timestamp!: string;

  static wrap<T>(data: T): PublicAboutUsEnvelopeDto<T> {
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
