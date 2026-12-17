import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { InternalServerErrorException } from '@nestjs/common';
import { DataSource, Repository, QueryRunner } from 'typeorm';
import { ContentAboutUsRepository } from './content-about-us.repository';
import { ContentAboutUsPage } from '../entities/content-about-us-page.entity';
import { ContentAboutUsBlock } from '../entities/content-about-us-block.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { AboutUsBlockType, AboutUsPageStatus } from '../enums/about-us.enum';

describe('ContentAboutUsRepository', () => {
  let repository: ContentAboutUsRepository;
  let pageRepo: jest.Mocked<Repository<ContentAboutUsPage>>;
  let dataSource: jest.Mocked<DataSource>;

  const mockHistoryBlock: Partial<ContentAboutUsBlock> = {
    id: 'block-uuid-history',
    pageId: 'page-uuid-1',
    type: AboutUsBlockType.HISTORY,
    draftText: 'Texto borrador de historia',
    draftImageAssetId: 'media-draft-1',
    draftImageAsset: {
      id: 'media-draft-1',
      storageKey: 'sensitive/internal/draft-key.png',
      originalName: 'historia-draft.png',
      mimeType: 'image/png',
      bytes: 2048,
      checksumSha256: 'sha256-draft-hash-secret',
      publicUrl: 'https://cdn.example.com/assets/draft-history.png',
      widthPx: 1920,
      heightPx: 1080,
      metadata: { bucket: 'internal-vault' },
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    } as unknown as ContentMediaAsset,
    publishedText: 'Texto publicado de historia',
    publishedImageAssetId: 'media-pub-1',
    publishedImageAsset: {
      id: 'media-pub-1',
      storageKey: 'sensitive/internal/pub-key.png',
      originalName: 'historia-published.png',
      mimeType: 'image/png',
      bytes: 2048,
      checksumSha256: 'sha256-pub-hash-secret',
      publicUrl: 'https://cdn.example.com/assets/published-history.png',
      widthPx: 1920,
      heightPx: 1080,
      metadata: { bucket: 'internal-vault' },
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    } as unknown as ContentMediaAsset,
    updatedAt: new Date('2026-09-24T18:00:00.000Z'),
  };

  const mockMissionBlock: Partial<ContentAboutUsBlock> = {
    id: 'block-uuid-mission',
    pageId: 'page-uuid-1',
    type: AboutUsBlockType.MISSION,
    draftText: 'Texto borrador de misión',
    draftImageAssetId: null,
    draftImageAsset: null,
    publishedText: 'Texto publicado de misión',
    publishedImageAssetId: null,
    publishedImageAsset: null,
    updatedAt: new Date('2026-09-24T18:00:00.000Z'),
  };

  const mockVisionBlock: Partial<ContentAboutUsBlock> = {
    id: 'block-uuid-vision',
    pageId: 'page-uuid-1',
    type: AboutUsBlockType.VISION,
    draftText: 'Texto borrador de visión',
    draftImageAssetId: null,
    draftImageAsset: null,
    publishedText: 'Texto publicado de visión',
    publishedImageAssetId: null,
    publishedImageAsset: null,
    updatedAt: new Date('2026-09-24T18:00:00.000Z'),
  };

  const mockCompletePage: Partial<ContentAboutUsPage> = {
    id: 'page-uuid-1',
    singletonKey: 1,
    status: AboutUsPageStatus.DRAFT,
    publishedAt: null,
    createdAt: new Date('2026-09-24T10:00:00.000Z'),
    updatedAt: new Date('2026-09-24T18:00:00.000Z'),
    blocks: [
      mockHistoryBlock as ContentAboutUsBlock,
      mockMissionBlock as ContentAboutUsBlock,
      mockVisionBlock as ContentAboutUsBlock,
    ],
  };

  beforeEach(async () => {
    const mockRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
      manager: {
        findOne: jest.fn(),
        save: jest.fn(),
      },
    };

    const mockDataSource = {
      createQueryRunner: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContentAboutUsRepository,
        {
          provide: getRepositoryToken(ContentAboutUsPage),
          useValue: mockRepo,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    repository = module.get<ContentAboutUsRepository>(ContentAboutUsRepository);
    pageRepo = module.get(getRepositoryToken(ContentAboutUsPage));
    dataSource = module.get(DataSource);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('findPageWithBlocks', () => {
    it('Test 1: Carga exitosa de la página singleton con sus 3 bloques requeridos (HISTORY, MISSION, VISION)', async () => {
      (pageRepo.manager.findOne as jest.Mock).mockResolvedValue(
        mockCompletePage,
      );

      const result = await repository.findPageWithBlocks();

      expect(result).toBeDefined();
      expect(result.id).toBe('page-uuid-1');
      expect(result.singletonKey).toBe(1);
      expect(result.blocks).toHaveLength(3);

      const types = result.blocks.map((b) => b.type);
      expect(types).toContain(AboutUsBlockType.HISTORY);
      expect(types).toContain(AboutUsBlockType.MISSION);
      expect(types).toContain(AboutUsBlockType.VISION);

      expect(pageRepo.manager.findOne).toHaveBeenCalledWith(
        ContentAboutUsPage,
        {
          where: { singletonKey: 1 },
          relations: {
            blocks: {
              draftImageAsset: true,
              publishedImageAsset: true,
            },
          },
        },
      );
    });

    it('Test 2: Si la base de datos retorna menos de 3 bloques (ej. datos incompletos o corruptos), debe lanzar InternalServerErrorException', async () => {
      const incompletePage: Partial<ContentAboutUsPage> = {
        ...mockCompletePage,
        blocks: [
          mockHistoryBlock as ContentAboutUsBlock,
          mockMissionBlock as ContentAboutUsBlock,
        ],
      };

      (pageRepo.manager.findOne as jest.Mock).mockResolvedValue(incompletePage);

      await expect(repository.findPageWithBlocks()).rejects.toThrow(
        InternalServerErrorException,
      );
      await expect(repository.findPageWithBlocks()).rejects.toThrow(
        'Inconsistencia en la configuración de Sobre Nosotros: se esperan exactamente los 3 bloques predefinidos',
      );
    });

    it('Test 2b: Si la página no existe en la base de datos, debe lanzar InternalServerErrorException', async () => {
      (pageRepo.manager.findOne as jest.Mock).mockResolvedValue(null);

      await expect(repository.findPageWithBlocks()).rejects.toThrow(
        InternalServerErrorException,
      );
    });

    it('Test 2c: Si hay 3 bloques pero con tipos repetidos o no válidos, debe lanzar InternalServerErrorException', async () => {
      const corruptedTypesPage: Partial<ContentAboutUsPage> = {
        ...mockCompletePage,
        blocks: [
          mockHistoryBlock as ContentAboutUsBlock,
          mockMissionBlock as ContentAboutUsBlock,
          {
            ...mockHistoryBlock,
            id: 'block-uuid-history-duplicated',
          } as ContentAboutUsBlock,
        ],
      };

      (pageRepo.manager.findOne as jest.Mock).mockResolvedValue(
        corruptedTypesPage,
      );

      await expect(repository.findPageWithBlocks()).rejects.toThrow(
        InternalServerErrorException,
      );
      await expect(repository.findPageWithBlocks()).rejects.toThrow(
        'Inconsistencia en la configuración de Sobre Nosotros: se esperan exactamente los 3 bloques predefinidos',
      );
    });
  });

  describe('findPageForUpdate', () => {
    it('Test 3: Bloqueo pesimista: verificar que findPageForUpdate ejecute la consulta utilizando el QueryRunner provisto con modo pessimistic_write', async () => {
      const mockQueryBuilder = {
        setLock: jest.fn().mockReturnThis(),
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockCompletePage),
      };

      const mockQueryRunner = {
        manager: {
          createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
        },
      } as unknown as QueryRunner;

      const result = await repository.findPageForUpdate(mockQueryRunner);

      expect(mockQueryRunner.manager.createQueryBuilder).toHaveBeenCalledWith(
        ContentAboutUsPage,
        'page',
      );
      expect(mockQueryBuilder.setLock).toHaveBeenCalledWith(
        'pessimistic_write',
        undefined,
        ['page'],
      );
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'page.singletonKey = :singletonKey',
        { singletonKey: 1 },
      );
      expect(mockQueryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'page.blocks',
        'block',
      );
      expect(mockQueryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'block.draftImageAsset',
        'draftImageAsset',
      );
      expect(mockQueryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'block.publishedImageAsset',
        'publishedImageAsset',
      );
      expect(result).toEqual(mockCompletePage);
    });

    it('Test 3b: Si findPageForUpdate no encuentra el registro singleton, debe lanzar InternalServerErrorException', async () => {
      const mockQueryBuilder = {
        setLock: jest.fn().mockReturnThis(),
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      };

      const mockQueryRunner = {
        manager: {
          createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
        },
      } as unknown as QueryRunner;

      await expect(
        repository.findPageForUpdate(mockQueryRunner),
      ).rejects.toThrow(InternalServerErrorException);
    });
  });

  describe('Mappers DTO y Sanitización Segura', () => {
    it('Test 4: Mapeo seguro: verificar que los objetos DTO resultantes no expongan la propiedad storageKey ni de draftImageAsset ni de publishedImageAsset', () => {
      const dto = repository.mapToDto(mockCompletePage as ContentAboutUsPage);

      expect(dto).toBeDefined();
      expect(dto.id).toBe('page-uuid-1');
      expect(dto.status).toBe(AboutUsPageStatus.DRAFT);
      expect(dto.blocks).toHaveLength(3);

      const historyBlockDto = dto.blocks.find(
        (b) => b.type === AboutUsBlockType.HISTORY,
      );
      expect(historyBlockDto).toBeDefined();

      expect(historyBlockDto?.draftImageAsset).toBeDefined();
      expect(
        (historyBlockDto?.draftImageAsset as any)?.storageKey,
      ).toBeUndefined();
      expect(
        (historyBlockDto?.draftImageAsset as any)?.checksumSha256,
      ).toBeUndefined();
      expect(
        (historyBlockDto?.draftImageAsset as any)?.metadata,
      ).toBeUndefined();
      expect(historyBlockDto?.draftImageAsset?.id).toBe('media-draft-1');
      expect(historyBlockDto?.draftImageAsset?.publicUrl).toBe(
        'https://cdn.example.com/assets/draft-history.png',
      );
      expect(historyBlockDto?.draftImageAsset?.widthPx).toBe(1920);
      expect(historyBlockDto?.draftImageAsset?.heightPx).toBe(1080);
      expect(historyBlockDto?.draftImageAsset?.alt).toBe('historia-draft.png');
      expect(historyBlockDto?.draftImageAsset?.originalName).toBe(
        'historia-draft.png',
      );

      expect(historyBlockDto?.publishedImageAsset).toBeDefined();
      expect(
        (historyBlockDto?.publishedImageAsset as any)?.storageKey,
      ).toBeUndefined();
      expect(
        (historyBlockDto?.publishedImageAsset as any)?.checksumSha256,
      ).toBeUndefined();
      expect(
        (historyBlockDto?.publishedImageAsset as any)?.metadata,
      ).toBeUndefined();
      expect(historyBlockDto?.publishedImageAsset?.id).toBe('media-pub-1');
      expect(historyBlockDto?.publishedImageAsset?.publicUrl).toBe(
        'https://cdn.example.com/assets/published-history.png',
      );
      expect(historyBlockDto?.publishedImageAsset?.widthPx).toBe(1920);
      expect(historyBlockDto?.publishedImageAsset?.heightPx).toBe(1080);
      expect(historyBlockDto?.publishedImageAsset?.alt).toBe(
        'historia-published.png',
      );
      expect(historyBlockDto?.publishedImageAsset?.originalName).toBe(
        'historia-published.png',
      );
    });
  });
});
