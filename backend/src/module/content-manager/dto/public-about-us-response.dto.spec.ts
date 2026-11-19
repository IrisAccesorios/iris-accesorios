import { NotFoundException } from '@nestjs/common';
import {
  AboutUsBlockType,
  AboutUsPageStatus,
} from '../enums/about-us.enum';
import { ContentAboutUsPage } from '../entities/content-about-us-page.entity';
import { ContentAboutUsBlock } from '../entities/content-about-us-block.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { PublicAboutUsResponseDto } from './public-about-us-response.dto';
import { PublicAboutUsBlockResponseDto } from './public-about-us-block-response.dto';

describe('PublicAboutUsResponseDto & PublicAboutUsBlockResponseDto (*.spec.ts)', () => {
  const publishedDate = new Date('2026-09-24T18:00:00.000Z');

  const mockHistoryAsset: Partial<ContentMediaAsset> = {
    id: 'asset-pub-history-1',
    publicUrl: 'https://cdn.example.com/content/about-us/history.webp',
    widthPx: 1200,
    heightPx: 800,
    originalName: 'historia-fundacion.jpg',
    storageKey: 'sensitive/internal/history.webp',
    checksumSha256: 'secret-checksum-sha256',
  };

  const mockMissionAsset: Partial<ContentMediaAsset> = {
    id: 'asset-pub-mission-1',
    publicUrl: 'https://cdn.example.com/content/about-us/mission.webp',
    widthPx: 1200,
    heightPx: 800,
    originalName: 'mision.jpg',
    storageKey: 'sensitive/internal/mission.webp',
    checksumSha256: 'secret-checksum-sha256',
  };

  const createMockBlocks = (): ContentAboutUsBlock[] => [
    {
      id: 'block-vision',
      type: AboutUsBlockType.VISION,
      draftText: 'Texto borrador visión no visible',
      draftImageAssetId: 'draft-asset-id',
      draftImageAsset: null,
      publishedText: 'Texto publicado de visión de la compañía',
      publishedImageAssetId: null,
      publishedImageAsset: null,
      updatedAt: new Date(),
    } as ContentAboutUsBlock,
    {
      id: 'block-history',
      type: AboutUsBlockType.HISTORY,
      draftText: 'Texto borrador historia no visible',
      draftImageAssetId: 'draft-asset-id',
      draftImageAsset: null,
      publishedText: 'Texto publicado de historia de la compañía',
      publishedImageAssetId: 'asset-pub-history-1',
      publishedImageAsset: mockHistoryAsset as ContentMediaAsset,
      updatedAt: new Date(),
    } as ContentAboutUsBlock,
    {
      id: 'block-mission',
      type: AboutUsBlockType.MISSION,
      draftText: 'Texto borrador misión no visible',
      draftImageAssetId: 'draft-asset-id',
      draftImageAsset: null,
      publishedText: 'Texto publicado de misión de la compañía',
      publishedImageAssetId: 'asset-pub-mission-1',
      publishedImageAsset: mockMissionAsset as ContentMediaAsset,
      updatedAt: new Date(),
    } as ContentAboutUsBlock,
  ];

  it('debe mapear y sanitizar la página publicada ordenando los bloques de forma determinista: HISTORY, MISSION, VISION', () => {
    const page: Partial<ContentAboutUsPage> = {
      id: 'page-1',
      status: AboutUsPageStatus.PUBLISHED,
      publishedAt: publishedDate,
      blocks: createMockBlocks(), // Proporcionados en orden desordenado [VISION, HISTORY, MISSION]
    };

    const dto = PublicAboutUsResponseDto.fromEntity(
      page as ContentAboutUsPage,
    );

    expect(dto).toBeDefined();
    expect(dto.publishedAt).toEqual(publishedDate);
    expect(dto.blocks).toHaveLength(3);

    expect(dto.blocks[0].type).toBe(AboutUsBlockType.HISTORY);
    expect(dto.blocks[1].type).toBe(AboutUsBlockType.MISSION);
    expect(dto.blocks[2].type).toBe(AboutUsBlockType.VISION);

    expect(dto.blocks[0].text).toBe(
      'Texto publicado de historia de la compañía',
    );
    expect(dto.blocks[1].text).toBe(
      'Texto publicado de misión de la compañía',
    );
    expect(dto.blocks[2].text).toBe(
      'Texto publicado de visión de la compañía',
    );

    expect(dto.blocks[0].image).toEqual({
      id: 'asset-pub-history-1',
      publicUrl: 'https://cdn.example.com/content/about-us/history.webp',
      widthPx: 1200,
      heightPx: 800,
      alt: 'historia-fundacion.jpg',
    });
    expect(dto.blocks[2].image).toBeNull();

    expect((dto.blocks[0].image as any).storageKey).toBeUndefined();
    expect((dto.blocks[0].image as any).checksumSha256).toBeUndefined();
    expect((dto.blocks[0] as any).draftText).toBeUndefined();
    expect((dto.blocks[0] as any).draftImageAssetId).toBeUndefined();
  });

  it('debe lanzar NotFoundException si la página está en estado DRAFT', () => {
    const page: Partial<ContentAboutUsPage> = {
      id: 'page-1',
      status: AboutUsPageStatus.DRAFT,
      publishedAt: null,
      blocks: createMockBlocks(),
    };

    expect(() =>
      PublicAboutUsResponseDto.fromEntity(page as ContentAboutUsPage),
    ).toThrow(NotFoundException);
    expect(() =>
      PublicAboutUsResponseDto.fromEntity(page as ContentAboutUsPage),
    ).toThrow('La página de Sobre Nosotros aún no ha sido publicada');
  });

  it('debe lanzar NotFoundException si la página está en PUBLISHED pero publishedAt es null', () => {
    const page: Partial<ContentAboutUsPage> = {
      id: 'page-1',
      status: AboutUsPageStatus.PUBLISHED,
      publishedAt: null,
      blocks: createMockBlocks(),
    };

    expect(() =>
      PublicAboutUsResponseDto.fromEntity(page as ContentAboutUsPage),
    ).toThrow(NotFoundException);
    expect(() =>
      PublicAboutUsResponseDto.fromEntity(page as ContentAboutUsPage),
    ).toThrow('La página de Sobre Nosotros aún no ha sido publicada');
  });

  it('PublicAboutUsBlockResponseDto.fromEntity debe manejar bloques con texto nulo asignando cadena vacía', () => {
    const block: Partial<ContentAboutUsBlock> = {
      type: AboutUsBlockType.HISTORY,
      publishedText: null,
      publishedImageAsset: null,
    };

    const dto = PublicAboutUsBlockResponseDto.fromEntity(
      block as ContentAboutUsBlock,
    );

    expect(dto.type).toBe(AboutUsBlockType.HISTORY);
    expect(dto.text).toBe('');
    expect(dto.image).toBeNull();
  });
});
