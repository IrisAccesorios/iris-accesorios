import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import * as crypto from 'crypto';
import { ContentAboutUsPage } from '../entities/content-about-us-page.entity';
import { ContentAboutUsBlock } from '../entities/content-about-us-block.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { AboutUsBlockType, AboutUsPageStatus } from '../enums/about-us.enum';
import { UpdateAboutUsBlockDto } from '../dto/update-about-us-block.dto';
import {
  AboutUsAdminResponseDto,
  AboutUsBlockAdminResponseDto,
} from '../dto/about-us-admin-response.dto';
import { PublicAboutUsResponseDto } from '../dto/public-about-us-response.dto';
import { ContentAboutUsRepository } from '../repositories/content-about-us.repository';
import { MediaProcessingService } from './media-processing.service';
import { AssetReferenceCheckerService } from './asset-reference-checker.service';
import { AuditService } from './audit.service';
import {
  MEDIA_STORAGE_PORT,
  ABOUT_US_ALLOWED_MIME_TYPES,
  ABOUT_US_MAX_SIZE_BYTES,
  ABOUT_US_STORAGE_PREFIX,
} from '../constants/content-manager.constants';
import type { MediaStoragePort } from '../interfaces/media-storage.port';
import { CurrentUserContext } from '../interfaces/user-context.interface';
import { ProcessedMediaFile } from '../interfaces/upload-options.interface';

@Injectable()
export class ContentAboutUsAdminService implements OnModuleInit {
  private readonly logger = new Logger(ContentAboutUsAdminService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly repository: ContentAboutUsRepository,
    private readonly mediaProcessingService: MediaProcessingService,
    @Inject(MEDIA_STORAGE_PORT)
    private readonly storagePort: MediaStoragePort,
    private readonly referenceChecker: AssetReferenceCheckerService,
    private readonly auditService: AuditService,
  ) {}

  onModuleInit() {
    this.referenceChecker.registerReferenceProvider(
      async (assetId: string) => {
        const blocks = await this.dataSource
          .getRepository(ContentAboutUsBlock)
          .find({
            where: [
              { draftImageAssetId: assetId },
              { publishedImageAssetId: assetId },
            ],
          });

        return blocks.map((b) => ({
          sectionName: 'Sobre Nosotros',
          referenceId: b.id,
          detail: `Bloque ${b.type} (draft: ${b.draftImageAssetId === assetId}, published: ${b.publishedImageAssetId === assetId})`,
        }));
      },
    );
  }

  /**
   * Consulta la página singleton y sus 3 bloques claramente diferenciados
   * entre snapshots de borrador y publicado.
   */
  async getAdminPage(): Promise<AboutUsAdminResponseDto> {
    const page = await this.repository.findPageWithBlocks();
    return AboutUsAdminResponseDto.fromEntity(page);
  }

  /**
   * Actualiza el snapshot de borrador de un bloque específico preservando
   * estrictamente intacto el contenido publicado.
   */
  async updateBlockDraft(
    type: AboutUsBlockType,
    dto: UpdateAboutUsBlockDto,
    file?: Express.Multer.File,
    userContext?: CurrentUserContext,
  ): Promise<AboutUsBlockAdminResponseDto> {
    if (typeof dto?.validateMultipartConflict === 'function') {
      dto.validateMultipartConflict(file);
    } else if (
      dto?.removeImage === true &&
      file &&
      file.buffer &&
      file.buffer.length > 0
    ) {
      throw new BadRequestException(
        'No se puede enviar un archivo de imagen y solicitar la eliminación de la imagen actual simultáneamente',
      );
    }

    let processed: ProcessedMediaFile | null = null;
    let publicUrl: string | null = null;

    if (file && file.buffer && file.buffer.length > 0) {
      processed = await this.mediaProcessingService.process(file, {
        allowedMimeTypes: [...ABOUT_US_ALLOWED_MIME_TYPES],
        maxSizeBytes: ABOUT_US_MAX_SIZE_BYTES,
        prefix: ABOUT_US_STORAGE_PREFIX,
        enforceDimensions: false,
      });

      const uploadResult = await this.storagePort.upload(
        processed.buffer,
        processed.storageKey,
        processed.mimeType,
      );
      publicUrl = uploadResult.publicUrl;
    }

    let targetBlock: ContentAboutUsBlock;
    let previousDraftAssetId: string | null = null;
    let previousStateSnapshot: any;

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const page = await this.repository.findPageForUpdate(queryRunner);

      const block = page.blocks?.find((b) => b.type === type);
      if (!block) {
        throw new NotFoundException(
          `Bloque de Sobre Nosotros de tipo '${type}' no encontrado.`,
        );
      }

      previousDraftAssetId = block.draftImageAssetId;
      previousStateSnapshot = {
        id: block.id,
        type: block.type,
        draftText: block.draftText,
        draftImageAssetId: block.draftImageAssetId,
        publishedText: block.publishedText,
        publishedImageAssetId: block.publishedImageAssetId,
      };

      if (dto.text !== undefined) {
        block.draftText = dto.text;
      }

      if (processed && publicUrl) {
        const mediaEntity = queryRunner.manager.create(ContentMediaAsset, {
          storageKey: processed.storageKey,
          publicUrl,
          originalName: processed.originalName,
          mimeType: processed.mimeType,
          extension: processed.extension,
          sizeBytes: processed.sizeBytes,
          checksumSha256: processed.checksumSha256,
          widthPx: processed.widthPx,
          heightPx: processed.heightPx,
        });

        const savedMedia = await queryRunner.manager.save(
          ContentMediaAsset,
          mediaEntity,
        );

        block.draftImageAssetId = savedMedia.id;
        block.draftImageAsset = savedMedia;
      } else if (dto.removeImage === true) {
        block.draftImageAssetId = null;
        block.draftImageAsset = null;
      }

      block.updatedAt = new Date();
      page.updatedAt = new Date();

      targetBlock = await queryRunner.manager.save(
        ContentAboutUsBlock,
        block,
      );
      await queryRunner.manager.save(ContentAboutUsPage, page);

      await queryRunner.commitTransaction();
    } catch (transactionError) {
      await queryRunner.rollbackTransaction();

      if (processed) {
        try {
          await this.storagePort.delete(processed.storageKey);
        } catch (compensateError) {
          this.logger.error(
            `Error en compensación al eliminar asset ${processed.storageKey}: ${compensateError}`,
          );
        }
      }

      throw transactionError;
    } finally {
      await queryRunner.release();
    }

    if (
      previousDraftAssetId &&
      previousDraftAssetId !== targetBlock.draftImageAssetId
    ) {
      try {
        const canDelete =
          await this.referenceChecker.canDeleteAsset(previousDraftAssetId);
        if (canDelete) {
          await this.referenceChecker.deleteAsset(previousDraftAssetId);
        }
      } catch (cleanupError) {
        this.logger.warn(
          `Limpieza post-commit del asset anterior de borrador (${previousDraftAssetId}): ${cleanupError}`,
        );
      }
    }

    await this.auditService.log({
      action: 'UPDATE_ABOUT_US_BLOCK_DRAFT',
      resource: 'content_about_us_block',
      resourceId: targetBlock.id,
      userContext,
      previousState: previousStateSnapshot,
      newState: {
        id: targetBlock.id,
        type: targetBlock.type,
        draftText: targetBlock.draftText,
        draftImageAssetId: targetBlock.draftImageAssetId,
        publishedText: targetBlock.publishedText,
        publishedImageAssetId: targetBlock.publishedImageAssetId,
      },
      metadata: {
        blockType: type,
        textModified: dto.text !== undefined,
        imageRemoved: dto.removeImage === true,
        imageReplaced: Boolean(processed && publicUrl),
        previousDraftAssetId,
        newDraftAssetId: targetBlock.draftImageAssetId,
      },
    });

    return AboutUsBlockAdminResponseDto.fromEntity(targetBlock);
  }

  /**
   * Publica atómicamente el contenido de Sobre Nosotros promoviendo los borradores
   * a snapshot publicado bajo bloqueo pesimista y verificación 'Todo o Nada'.
   */
  async publishAboutUs(userContext?: CurrentUserContext): Promise<void> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('READ COMMITTED');

    const replacedAssetIds: string[] = [];
    let pageId: string | undefined;
    let contentHashSha256 = '';

    try {
      const page = await queryRunner.manager
        .createQueryBuilder(ContentAboutUsPage, 'page')
        .setLock('pessimistic_write', undefined, ['page'])
        .leftJoinAndSelect('page.blocks', 'block')
        .where('page.singletonKey = :singletonKey', { singletonKey: 1 })
        .getOne();

      if (!page) {
        throw new ConflictException(
          'Inconsistencia en la estructura de bloques de Sobre Nosotros',
        );
      }

      pageId = page.id;
      const blocks = page.blocks || [];
      const expectedTypes = [
        AboutUsBlockType.HISTORY,
        AboutUsBlockType.MISSION,
        AboutUsBlockType.VISION,
      ];
      const foundTypes = new Set(blocks.map((b) => b.type));

      if (
        blocks.length !== 3 ||
        !expectedTypes.every((type) => foundTypes.has(type))
      ) {
        throw new ConflictException(
          'Inconsistencia en la estructura de bloques de Sobre Nosotros',
        );
      }

      for (const block of blocks) {
        const textIsValid =
          typeof block.draftText === 'string' &&
          block.draftText.trim().length > 0;

        if (!textIsValid || !block.draftImageAssetId) {
          throw new ConflictException(
            `El bloque ${block.type} requiere texto e imagen de borrador válidos para publicar`,
          );
        }

        const activeAsset = await queryRunner.manager.findOne(
          ContentMediaAsset,
          {
            where: {
              id: block.draftImageAssetId,
              deletedAt: IsNull(),
            },
          },
        );

        if (!activeAsset) {
          throw new ConflictException(
            `El bloque ${block.type} requiere texto e imagen de borrador válidos para publicar`,
          );
        }
      }

      for (const block of blocks) {
        const previousPublishedAssetId = block.publishedImageAssetId;
        if (
          previousPublishedAssetId &&
          previousPublishedAssetId !== block.draftImageAssetId
        ) {
          replacedAssetIds.push(previousPublishedAssetId);
        }

        block.publishedText = (block.draftText as string).trim();
        block.publishedImageAssetId = block.draftImageAssetId;
        await queryRunner.manager.save(ContentAboutUsBlock, block);
      }

      const now = new Date();
      page.status = AboutUsPageStatus.PUBLISHED;
      page.publishedAt = now;
      page.updatedAt = now;
      await queryRunner.manager.save(ContentAboutUsPage, page);

      const snapshotData = blocks
        .slice()
        .sort((a, b) => a.type.localeCompare(b.type))
        .map((b) => ({
          type: b.type,
          text: b.publishedText,
          assetId: b.publishedImageAssetId,
        }));
      contentHashSha256 = crypto
        .createHash('sha256')
        .update(JSON.stringify(snapshotData))
        .digest('hex');

      await queryRunner.commitTransaction();
    } catch (transactionError) {
      await queryRunner.rollbackTransaction();
      throw transactionError;
    } finally {
      await queryRunner.release();
    }

    for (const assetId of new Set(replacedAssetIds)) {
      try {
        const canDelete = await this.referenceChecker.canDeleteAsset(assetId);
        if (canDelete) {
          await this.referenceChecker.deleteAsset(assetId);
        }
      } catch (cleanupError) {
        this.logger.warn(
          `Limpieza post-commit del asset reemplazado (${assetId}): ${cleanupError}`,
        );
      }
    }

    await this.auditService.log({
      action: 'PUBLISH_ABOUT_US',
      resource: 'content_about_us_page',
      resourceId: pageId,
      userContext,
      newState: {
        status: AboutUsPageStatus.PUBLISHED,
        publishedAt: new Date().toISOString(),
        contentHashSha256,
      },
      metadata: {
        action: 'PUBLISH',
        replacedAssetCount: replacedAssetIds.length,
        contentHashSha256,
      },
    });
  }

  /**
   * Retorna la página pública de Sobre Nosotros y sus 3 bloques ordenados determinísticamente.
   */
  async getPublicAboutUs(): Promise<PublicAboutUsResponseDto> {
    const page = await this.dataSource
      .getRepository(ContentAboutUsPage)
      .findOne({
        where: { singletonKey: 1 },
        relations: {
          blocks: {
            publishedImageAsset: true,
          },
        },
      });

    if (!page || page.status !== AboutUsPageStatus.PUBLISHED || !page.publishedAt) {
      throw new NotFoundException(
        'La página de Sobre Nosotros aún no ha sido publicada',
      );
    }

    return PublicAboutUsResponseDto.fromEntity(page);
  }
}

