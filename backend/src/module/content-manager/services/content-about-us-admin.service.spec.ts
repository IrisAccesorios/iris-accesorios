import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, QueryRunner } from 'typeorm';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ContentAboutUsAdminService } from './content-about-us-admin.service';
import { ContentAboutUsRepository } from '../repositories/content-about-us.repository';
import { MediaProcessingService } from './media-processing.service';
import { AssetReferenceCheckerService } from './asset-reference-checker.service';
import { AuditService } from './audit.service';
import { MEDIA_STORAGE_PORT } from '../constants/content-manager.constants';
import { AboutUsBlockType, AboutUsPageStatus } from '../enums/about-us.enum';
import { ContentAboutUsPage } from '../entities/content-about-us-page.entity';
import { ContentAboutUsBlock } from '../entities/content-about-us-block.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { CurrentUserContext } from '../interfaces/user-context.interface';

describe('ContentAboutUsAdminService (*.spec.ts)', () => {
  let service: ContentAboutUsAdminService;
  let repository: jest.Mocked<ContentAboutUsRepository>;
  let mediaProcessingService: jest.Mocked<MediaProcessingService>;
  let storagePort: { upload: jest.Mock; delete: jest.Mock };
  let referenceChecker: jest.Mocked<AssetReferenceCheckerService>;
  let auditService: jest.Mocked<AuditService>;
  let dataSource: jest.Mocked<DataSource>;
  let queryRunner: jest.Mocked<QueryRunner>;
  let mockQueryBuilder: any;

  const mockUserContext: CurrentUserContext = {
    userId: 'admin-uuid-1',
    email: 'admin@enterprise.com',
    roles: ['ADMIN'],
    ipAddress: '127.0.0.1',
    userAgent: 'Jest-Test-Runner',
  };

  const mockDraftAsset: Partial<ContentMediaAsset> = {
    id: 'draft-asset-uuid-1',
    storageKey: 'content/about-us/draft-history.webp',
    publicUrl: 'https://cdn.example.com/content/about-us/draft-history.webp',
    originalName: 'historia-draft.jpg',
    mimeType: 'image/webp',
    widthPx: 1200,
    heightPx: 800,
  };

  const mockPublishedAsset: Partial<ContentMediaAsset> = {
    id: 'pub-asset-uuid-1',
    storageKey: 'content/about-us/published-history.webp',
    publicUrl:
      'https://cdn.example.com/content/about-us/published-history.webp',
    originalName: 'historia-published.jpg',
    mimeType: 'image/webp',
    widthPx: 1200,
    heightPx: 800,
  };

  const createMockBlocks = (): ContentAboutUsBlock[] => [
    {
      id: 'block-history-1',
      pageId: 'page-singleton-1',
      type: AboutUsBlockType.HISTORY,
      draftText: 'Historia borrador original',
      draftImageAssetId: 'draft-asset-uuid-1',
      draftImageAsset: mockDraftAsset as ContentMediaAsset,
      publishedText: 'Historia publicada protegida',
      publishedImageAssetId: 'pub-asset-uuid-1',
      publishedImageAsset: mockPublishedAsset as ContentMediaAsset,
      updatedAt: new Date('2026-09-24T10:00:00.000Z'),
    } as ContentAboutUsBlock,
    {
      id: 'block-mission-1',
      pageId: 'page-singleton-1',
      type: AboutUsBlockType.MISSION,
      draftText: 'Misión borrador original',
      draftImageAssetId: null,
      draftImageAsset: null,
      publishedText: 'Misión publicada protegida',
      publishedImageAssetId: null,
      publishedImageAsset: null,
      updatedAt: new Date('2026-09-24T10:00:00.000Z'),
    } as ContentAboutUsBlock,
    {
      id: 'block-vision-1',
      pageId: 'page-singleton-1',
      type: AboutUsBlockType.VISION,
      draftText: 'Visión borrador original',
      draftImageAssetId: null,
      draftImageAsset: null,
      publishedText: 'Visión publicada protegida',
      publishedImageAssetId: null,
      publishedImageAsset: null,
      updatedAt: new Date('2026-09-24T10:00:00.000Z'),
    } as ContentAboutUsBlock,
  ];

  const createMockPage = (
    status = AboutUsPageStatus.DRAFT,
    publishedAt: Date | null = null,
  ): ContentAboutUsPage => ({
    id: 'page-singleton-1',
    singletonKey: 1,
    status,
    publishedAt,
    createdAt: new Date('2026-09-24T10:00:00.000Z'),
    updatedAt: new Date('2026-09-24T10:00:00.000Z'),
    blocks: createMockBlocks(),
  });

  const createFullyValidPublishablePage = (): ContentAboutUsPage => ({
    id: 'page-singleton-1',
    singletonKey: 1,
    status: AboutUsPageStatus.DRAFT,
    publishedAt: null,
    createdAt: new Date('2026-09-24T10:00:00.000Z'),
    updatedAt: new Date('2026-09-24T10:00:00.000Z'),
    blocks: [
      {
        id: 'block-history-1',
        pageId: 'page-singleton-1',
        type: AboutUsBlockType.HISTORY,
        draftText: 'Historia de la empresa desde 2010.',
        draftImageAssetId: 'draft-asset-historia',
        draftImageAsset: {
          ...mockDraftAsset,
          id: 'draft-asset-historia',
        } as ContentMediaAsset,
        publishedText: 'Historia previa publicada',
        publishedImageAssetId: 'old-pub-asset-historia',
        publishedImageAsset: {
          ...mockPublishedAsset,
          id: 'old-pub-asset-historia',
        } as ContentMediaAsset,
        updatedAt: new Date('2026-09-24T10:00:00.000Z'),
      } as ContentAboutUsBlock,
      {
        id: 'block-mission-1',
        pageId: 'page-singleton-1',
        type: AboutUsBlockType.MISSION,
        draftText: 'Nuestra misión es transformar empresas.',
        draftImageAssetId: 'draft-asset-mision',
        draftImageAsset: {
          ...mockDraftAsset,
          id: 'draft-asset-mision',
        } as ContentMediaAsset,
        publishedText: null,
        publishedImageAssetId: null,
        publishedImageAsset: null,
        updatedAt: new Date('2026-09-24T10:00:00.000Z'),
      } as ContentAboutUsBlock,
      {
        id: 'block-vision-1',
        pageId: 'page-singleton-1',
        type: AboutUsBlockType.VISION,
        draftText: 'Nuestra visión es ser líderes globales.',
        draftImageAssetId: 'draft-asset-vision',
        draftImageAsset: {
          ...mockDraftAsset,
          id: 'draft-asset-vision',
        } as ContentMediaAsset,
        publishedText: null,
        publishedImageAssetId: null,
        publishedImageAsset: null,
        updatedAt: new Date('2026-09-24T10:00:00.000Z'),
      } as ContentAboutUsBlock,
    ],
  });

  beforeEach(async () => {
    mockQueryBuilder = {
      setLock: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(createFullyValidPublishablePage()),
    };

    queryRunner = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      manager: {
        create: jest.fn().mockImplementation((_entity, data) => ({ ...data })),
        save: jest
          .fn()
          .mockImplementation((_entity, data) =>
            Promise.resolve({ ...data, id: data.id || 'new-uuid-saved' }),
          ),
        findOne: jest
          .fn()
          .mockResolvedValue({ id: 'active-asset-id', deletedAt: null }),
        createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
      },
    } as unknown as jest.Mocked<QueryRunner>;

    dataSource = {
      createQueryRunner: jest.fn().mockReturnValue(queryRunner),
      getRepository: jest.fn().mockReturnValue({
        find: jest.fn().mockResolvedValue([]),
        findOne: jest
          .fn()
          .mockResolvedValue(
            createMockPage(
              AboutUsPageStatus.PUBLISHED,
              new Date('2026-09-24T12:00:00.000Z'),
            ),
          ),
      }),
    } as unknown as jest.Mocked<DataSource>;

    repository = {
      findPageWithBlocks: jest.fn().mockResolvedValue(createMockPage()),
      findPageForUpdate: jest.fn().mockResolvedValue(createMockPage()),
    } as unknown as jest.Mocked<ContentAboutUsRepository>;

    mediaProcessingService = {
      process: jest.fn().mockResolvedValue({
        buffer: Buffer.from('processed-img-buffer'),
        storageKey: 'content/about-us/new-processed-image.webp',
        publicUrl:
          'https://cdn.example.com/content/about-us/new-processed-image.webp',
        originalName: 'nueva-imagen.png',
        mimeType: 'image/webp',
        extension: '.webp',
        sizeBytes: 1024,
        checksumSha256: 'checksum-new-image',
        widthPx: 1200,
        heightPx: 800,
      }),
    } as unknown as jest.Mocked<MediaProcessingService>;

    storagePort = {
      upload: jest.fn().mockResolvedValue({
        publicUrl:
          'https://cdn.example.com/content/about-us/new-processed-image.webp',
        storageKey: 'content/about-us/new-processed-image.webp',
      }),
      delete: jest.fn().mockResolvedValue(undefined),
    };

    referenceChecker = {
      registerReferenceProvider: jest.fn(),
      canDeleteAsset: jest.fn().mockResolvedValue(true),
      deleteAsset: jest.fn().mockResolvedValue({ success: true }),
    } as unknown as jest.Mocked<AssetReferenceCheckerService>;

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<AuditService>;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContentAboutUsAdminService,
        { provide: DataSource, useValue: dataSource },
        { provide: ContentAboutUsRepository, useValue: repository },
        { provide: MediaProcessingService, useValue: mediaProcessingService },
        { provide: MEDIA_STORAGE_PORT, useValue: storagePort },
        { provide: AssetReferenceCheckerService, useValue: referenceChecker },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<ContentAboutUsAdminService>(
      ContentAboutUsAdminService,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('Caso 1: Actualización exitosa solo de draftText verificando que no se alteren draftImageAssetId, publishedText ni publishedImageAssetId', async () => {
    const pageMock = createMockPage();
    repository.findPageForUpdate.mockResolvedValueOnce(pageMock);

    const result = await service.updateBlockDraft(
      AboutUsBlockType.HISTORY,
      { text: 'Nueva historia en borrador modificada' },
      undefined,
      mockUserContext,
    );

    expect(queryRunner.startTransaction).toHaveBeenCalled();
    expect(queryRunner.commitTransaction).toHaveBeenCalled();

    expect(result.draftText).toBe('Nueva historia en borrador modificada');
    expect(result.publishedText).toBe('Historia publicada protegida');
    expect(result.publishedImage?.id).toBe('pub-asset-uuid-1');

    const savedBlock = (queryRunner.manager.save as jest.Mock).mock.calls.find(
      (call) => call[0] === ContentAboutUsBlock,
    )?.[1];
    expect(savedBlock.draftImageAssetId).toBe('draft-asset-uuid-1');
    expect(savedBlock.publishedText).toBe('Historia publicada protegida');
    expect(savedBlock.publishedImageAssetId).toBe('pub-asset-uuid-1');

    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPDATE_ABOUT_US_BLOCK_DRAFT',
        metadata: expect.objectContaining({
          blockType: AboutUsBlockType.HISTORY,
          textModified: true,
        }),
      }),
    );
  });

  it('Caso 2: Reemplazo exitoso de imagen: sube nuevo asset, actualiza draftImageAssetId y valida que el asset anterior se evalúe con AssetReferenceCheckerService', async () => {
    const pageMock = createMockPage();
    repository.findPageForUpdate.mockResolvedValueOnce(pageMock);

    const mockFile = {
      buffer: Buffer.from('test-image-data'),
      size: 500,
      mimetype: 'image/png',
      originalname: 'nueva-imagen.png',
    } as Express.Multer.File;

    const result = await service.updateBlockDraft(
      AboutUsBlockType.HISTORY,
      {},
      mockFile,
      mockUserContext,
    );

    expect(mediaProcessingService.process).toHaveBeenCalled();
    expect(storagePort.upload).toHaveBeenCalled();

    const savedMediaCall = (
      queryRunner.manager.save as jest.Mock
    ).mock.calls.find((call) => call[0] === ContentMediaAsset);
    expect(savedMediaCall).toBeDefined();

    expect(referenceChecker.canDeleteAsset).toHaveBeenCalledWith(
      'draft-asset-uuid-1',
    );
    expect(referenceChecker.deleteAsset).toHaveBeenCalledWith(
      'draft-asset-uuid-1',
    );

    expect(result.publishedImage?.id).toBe('pub-asset-uuid-1');
  });

  it('Caso 3: Enviar removeImage = true asigna draftImageAssetId = null sin afectar publishedImageAssetId', async () => {
    const pageMock = createMockPage();
    repository.findPageForUpdate.mockResolvedValueOnce(pageMock);

    const result = await service.updateBlockDraft(
      AboutUsBlockType.HISTORY,
      { removeImage: true },
      undefined,
      mockUserContext,
    );

    expect(queryRunner.commitTransaction).toHaveBeenCalled();
    expect(result.draftImage).toBeNull();
    expect(result.publishedImage?.id).toBe('pub-asset-uuid-1');

    const savedBlock = (queryRunner.manager.save as jest.Mock).mock.calls.find(
      (call) => call[0] === ContentAboutUsBlock,
    )?.[1];
    expect(savedBlock.draftImageAssetId).toBeNull();
    expect(savedBlock.publishedImageAssetId).toBe('pub-asset-uuid-1');

    expect(referenceChecker.canDeleteAsset).toHaveBeenCalledWith(
      'draft-asset-uuid-1',
    );
    expect(referenceChecker.deleteAsset).toHaveBeenCalledWith(
      'draft-asset-uuid-1',
    );
  });

  it('Caso 4: Rechazo ante conflicto multipart cuando se envía archivo de imagen y removeImage = true simultáneamente', async () => {
    const mockFile = {
      buffer: Buffer.from('test-image'),
      size: 1024,
    } as Express.Multer.File;

    await expect(
      service.updateBlockDraft(
        AboutUsBlockType.HISTORY,
        { removeImage: true },
        mockFile,
        mockUserContext,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(dataSource.createQueryRunner).not.toHaveBeenCalled();
  });

  it('Caso 5 (Prueba de regresión / Subtarea 18): Demostrar que una edición sobre draftText y draftImageAssetId en un bloque previamente publicado conserva inalterados los campos publishedText, publishedImageAssetId y el estado general de publicación de la página', async () => {
    const publishedDate = new Date('2026-09-20T12:00:00.000Z');
    const publishedPageMock = createMockPage(
      AboutUsPageStatus.PUBLISHED,
      publishedDate,
    );
    repository.findPageForUpdate.mockResolvedValueOnce(publishedPageMock);

    const mockFile = {
      buffer: Buffer.from('new-draft-image'),
      size: 512,
      mimetype: 'image/png',
      originalname: 'nuevo-draft.png',
    } as Express.Multer.File;

    const result = await service.updateBlockDraft(
      AboutUsBlockType.HISTORY,
      { text: 'Texto borrador totalmente nuevo' },
      mockFile,
      mockUserContext,
    );

    expect(result.draftText).toBe('Texto borrador totalmente nuevo');
    expect(result.publishedText).toBe('Historia publicada protegida');
    expect(result.publishedImage?.id).toBe('pub-asset-uuid-1');

    const savedPage = (queryRunner.manager.save as jest.Mock).mock.calls.find(
      (call) => call[0] === ContentAboutUsPage,
    )?.[1];
    expect(savedPage.status).toBe(AboutUsPageStatus.PUBLISHED);
    expect(savedPage.publishedAt).toEqual(publishedDate);

    const savedBlock = (queryRunner.manager.save as jest.Mock).mock.calls.find(
      (call) => call[0] === ContentAboutUsBlock,
    )?.[1];
    expect(savedBlock.publishedText).toBe('Historia publicada protegida');
    expect(savedBlock.publishedImageAssetId).toBe('pub-asset-uuid-1');
  });

  it('Caso 6: Rollback y compensación en storage si la base de datos lanza un error durante la actualización del bloque', async () => {
    const pageMock = createMockPage();
    repository.findPageForUpdate.mockResolvedValueOnce(pageMock);

    const mockFile = {
      buffer: Buffer.from('test-image'),
      size: 500,
      mimetype: 'image/png',
    } as Express.Multer.File;

    (queryRunner.manager.save as jest.Mock).mockRejectedValueOnce(
      new Error('Fallo crítico en base de datos al persistir asset'),
    );

    await expect(
      service.updateBlockDraft(
        AboutUsBlockType.HISTORY,
        {},
        mockFile,
        mockUserContext,
      ),
    ).rejects.toThrow('Fallo crítico en base de datos al persistir asset');

    expect(queryRunner.rollbackTransaction).toHaveBeenCalled();
    expect(storagePort.delete).toHaveBeenCalledWith(
      'content/about-us/new-processed-image.webp',
    );
    expect(queryRunner.release).toHaveBeenCalled();
  });

  describe('publishAboutUs() & getPublicAboutUs() - BE - CONT - 10', () => {
    it('Test 1 (Publicación Todo o Nada / 409): Si 2 bloques están completos pero 1 bloque (ej. VISION) tiene draftText vacío (o solo espacios), verificar que lance ConflictException (409) y ejecute rollbackTransaction', async () => {
      const pageWithEmptyVisionText = createFullyValidPublishablePage();
      const visionBlock = pageWithEmptyVisionText.blocks.find(
        (b) => b.type === AboutUsBlockType.VISION,
      )!;
      visionBlock.draftText = '   ';
      mockQueryBuilder.getOne.mockResolvedValueOnce(pageWithEmptyVisionText);

      await expect(service.publishAboutUs(mockUserContext)).rejects.toThrow(
        new ConflictException(
          'El bloque VISION requiere texto e imagen de borrador válidos para publicar',
        ),
      );

      expect(queryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(queryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(queryRunner.release).toHaveBeenCalledTimes(1);
    });

    it('Test 2 (Imagen faltante / 409): Si un bloque no tiene draftImageAssetId, verificar que aborte y lance ConflictException (409)', async () => {
      const pageWithMissingImage = createFullyValidPublishablePage();
      const missionBlock = pageWithMissingImage.blocks.find(
        (b) => b.type === AboutUsBlockType.MISSION,
      )!;
      missionBlock.draftImageAssetId = null;
      mockQueryBuilder.getOne.mockResolvedValueOnce(pageWithMissingImage);

      await expect(service.publishAboutUs(mockUserContext)).rejects.toThrow(
        new ConflictException(
          'El bloque MISSION requiere texto e imagen de borrador válidos para publicar',
        ),
      );

      expect(queryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(queryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(queryRunner.release).toHaveBeenCalledTimes(1);
    });

    it('Test 3 (Publicación Exitosa Atómica): Verificar que ante datos completos, en el mismo commit se promuevan draftText a publishedText y draftImageAssetId a publishedImageAssetId en los 3 bloques a la vez, y se actualice publishedAt', async () => {
      const validPage = createFullyValidPublishablePage();
      mockQueryBuilder.getOne.mockResolvedValueOnce(validPage);

      await service.publishAboutUs(mockUserContext);

      expect(queryRunner.startTransaction).toHaveBeenCalled();
      expect(queryRunner.commitTransaction).toHaveBeenCalled();
      expect(queryRunner.rollbackTransaction).not.toHaveBeenCalled();
      expect(queryRunner.release).toHaveBeenCalled();

      const savedBlocks = (queryRunner.manager.save as jest.Mock).mock.calls
        .filter((call) => call[0] === ContentAboutUsBlock)
        .map((call) => call[1]);

      expect(savedBlocks).toHaveLength(3);
      for (const block of savedBlocks) {
        expect(block.publishedText).toBe(block.draftText.trim());
        expect(block.publishedImageAssetId).toBe(block.draftImageAssetId);
      }

      const savedPage = (queryRunner.manager.save as jest.Mock).mock.calls.find(
        (call) => call[0] === ContentAboutUsPage,
      )?.[1];
      expect(savedPage.status).toBe(AboutUsPageStatus.PUBLISHED);
      expect(savedPage.publishedAt).toBeInstanceOf(Date);
      expect(savedPage.updatedAt).toBeInstanceOf(Date);

      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PUBLISH_ABOUT_US',
          resource: 'content_about_us_page',
          userContext: mockUserContext,
          newState: expect.objectContaining({
            status: AboutUsPageStatus.PUBLISHED,
            contentHashSha256: expect.any(String),
          }),
        }),
      );
    });

    it('Test 4 (Preservación de Drafts): Verificar que tras la publicación, los valores de draftText y draftImageAssetId no sean borrados ni reseteados a null', async () => {
      const validPage = createFullyValidPublishablePage();
      const initialDraftHistoryText = validPage.blocks[0].draftText;
      const initialDraftHistoryAsset = validPage.blocks[0].draftImageAssetId;
      mockQueryBuilder.getOne.mockResolvedValueOnce(validPage);

      await service.publishAboutUs(mockUserContext);

      const savedBlocks = (queryRunner.manager.save as jest.Mock).mock.calls
        .filter((call) => call[0] === ContentAboutUsBlock)
        .map((call) => call[1]);

      const historyBlock = savedBlocks.find(
        (b) => b.type === AboutUsBlockType.HISTORY,
      );
      expect(historyBlock.draftText).toBe(initialDraftHistoryText);
      expect(historyBlock.draftImageAssetId).toBe(initialDraftHistoryAsset);

      for (const block of savedBlocks) {
        expect(block.draftText).not.toBeNull();
        expect(block.draftImageAssetId).not.toBeNull();
      }
    });

    it('Test 5 (Aislamiento de Concurrencia): Verificar que publishAboutUs solicite la consulta con bloqueo pesimista pessimistic_write (FOR UPDATE) sobre el QueryRunner para impedir snapshots híbridos con ediciones concurrentes', async () => {
      const validPage = createFullyValidPublishablePage();
      mockQueryBuilder.getOne.mockResolvedValueOnce(validPage);

      await service.publishAboutUs(mockUserContext);

      expect(queryRunner.manager.createQueryBuilder).toHaveBeenCalledWith(
        ContentAboutUsPage,
        'page',
      );
      expect(mockQueryBuilder.setLock).toHaveBeenCalledWith(
        'pessimistic_write',
        undefined,
        ['page'],
      );
      expect(mockQueryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'page.blocks',
        'block',
      );
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'page.singletonKey = :singletonKey',
        { singletonKey: 1 },
      );
    });

    it('Test 6 (Lectura Pública): Verificar que getPublicAboutUs retorne 404 si la página está en DRAFT y que al estar publicada exponga exclusivamente publishedText sin filtrar propiedades de borrador', async () => {
      const draftPage = createMockPage(AboutUsPageStatus.DRAFT, null);
      (dataSource.getRepository as jest.Mock)().findOne.mockResolvedValueOnce(
        draftPage,
      );
      await expect(service.getPublicAboutUs()).rejects.toThrow(
        NotFoundException,
      );

      const publishedPage = createMockPage(
        AboutUsPageStatus.PUBLISHED,
        new Date('2026-09-24T15:00:00.000Z'),
      );
      publishedPage.blocks = [
        {
          ...createMockBlocks()[0],
          draftText: 'BORRADOR SECRETO NO PUBLICO',
          draftImageAssetId: 'draft-secret-asset',
          publishedText: 'Historia Visible Publicada',
          publishedImageAsset: mockPublishedAsset as ContentMediaAsset,
        },
        {
          ...createMockBlocks()[1],
          draftText: 'BORRADOR MISION SECRETO',
          draftImageAssetId: 'draft-secret-asset-2',
          publishedText: 'Misión Visible Publicada',
          publishedImageAsset: mockPublishedAsset as ContentMediaAsset,
        },
        {
          ...createMockBlocks()[2],
          draftText: 'BORRADOR VISION SECRETO',
          draftImageAssetId: 'draft-secret-asset-3',
          publishedText: 'Visión Visible Publicada',
          publishedImageAsset: mockPublishedAsset as ContentMediaAsset,
        },
      ];

      (dataSource.getRepository as jest.Mock)().findOne.mockResolvedValueOnce(
        publishedPage,
      );

      const publicDto = await service.getPublicAboutUs();

      expect(publicDto.publishedAt).toEqual(
        new Date('2026-09-24T15:00:00.000Z'),
      );
      expect(publicDto.blocks).toHaveLength(3);

      for (const block of publicDto.blocks) {
        expect((block as any).draftText).toBeUndefined();
        expect((block as any).draftImageAssetId).toBeUndefined();
        expect((block as any).storageKey).toBeUndefined();
        expect((block as any).checksumSha256).toBeUndefined();
      }

      expect(publicDto.blocks[0].text).toBe('Historia Visible Publicada');
      expect(publicDto.blocks[1].text).toBe('Misión Visible Publicada');
      expect(publicDto.blocks[2].text).toBe('Visión Visible Publicada');
    });

    it('Caso Adicional: Verificación estructural de integridad lanza ConflictException (409) si faltan bloques', async () => {
      const invalidPage = createFullyValidPublishablePage();
      invalidPage.blocks.pop();
      mockQueryBuilder.getOne.mockResolvedValueOnce(invalidPage);

      await expect(service.publishAboutUs(mockUserContext)).rejects.toThrow(
        new ConflictException(
          'Inconsistencia en la estructura de bloques de Sobre Nosotros',
        ),
      );

      expect(queryRunner.rollbackTransaction).toHaveBeenCalled();
    });

    it('Caso Adicional: Limpieza post-commit evalúa canDeleteAsset y elimina huérfanos reemplazados', async () => {
      const validPage = createFullyValidPublishablePage();
      mockQueryBuilder.getOne.mockResolvedValueOnce(validPage);
      referenceChecker.canDeleteAsset.mockResolvedValueOnce(true);

      await service.publishAboutUs(mockUserContext);

      expect(referenceChecker.canDeleteAsset).toHaveBeenCalledWith(
        'old-pub-asset-historia',
      );
      expect(referenceChecker.deleteAsset).toHaveBeenCalledWith(
        'old-pub-asset-historia',
      );
    });
  });
});
