import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { ContentLogoConfig } from '../entities/content-logo-config.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { MediaProcessingService } from './media-processing.service';
import { AssetReferenceCheckerService } from './asset-reference-checker.service';
import { AuditService } from './audit.service';
import {
  MEDIA_STORAGE_PORT,
  LOGO_ALLOWED_MIME_TYPES,
  LOGO_MAX_SIZE_BYTES,
  LOGO_STORAGE_PREFIX,
  LOGO_SINGLETON_KEY,
  LOGO_PLACEMENTS,
  LogoPlacement,
} from '../constants/content-manager.constants';
import type { MediaStoragePort } from '../interfaces/media-storage.port';
import { CurrentUserContext } from '../interfaces/user-context.interface';

@Injectable()
export class ContentLogoService implements OnModuleInit {
  private readonly logger = new Logger(ContentLogoService.name);

  constructor(
    @InjectRepository(ContentLogoConfig)
    private readonly logoRepository: Repository<ContentLogoConfig>,
    private readonly dataSource: DataSource,
    private readonly mediaProcessingService: MediaProcessingService,
    @Inject(MEDIA_STORAGE_PORT)
    private readonly storagePort: MediaStoragePort,
    private readonly referenceChecker: AssetReferenceCheckerService,
    private readonly auditService: AuditService,
  ) {}

  onModuleInit() {
    this.referenceChecker.registerReferenceProvider(async (assetId: string) => {
      const activeLogo = await this.logoRepository.findOne({
        where: { singletonKey: LOGO_SINGLETON_KEY, imageAssetId: assetId },
      });

      if (activeLogo) {
        return [
          {
            sectionName: 'Logo',
            referenceId: activeLogo.id,
            detail: 'Logotipo principal activo del portal',
          },
        ];
      }

      return [];
    });
  }

  /**
   * Consulta la configuración singleton del logotipo del portal.
   * Si no existe fila en la base de datos, lanza NotFoundException (404).
   */
  private assertPlacement(
    placement: string,
  ): asserts placement is LogoPlacement {
    if (!(LOGO_PLACEMENTS as readonly string[]).includes(placement)) {
      throw new BadRequestException(
        'Ubicación de logo inválida: erp, store_header o store_footer',
      );
    }
  }

  async getLogoConfig(
    placement: LogoPlacement = 'store_header',
  ): Promise<ContentLogoConfig> {
    const logo = await this.logoRepository.findOne({
      where: { placement },
      relations: { imageAsset: true },
    });

    if (!logo) {
      throw new NotFoundException(
        'Logo no configurado en el sistema. Debe cargarse un logotipo inicial.',
      );
    }

    return logo;
  }

  /** Configuración efectiva y fallback; nunca crea ni altera otro placement. */
  async getResolvedLogoConfig(placement: string): Promise<{
    placement: LogoPlacement;
    configured: boolean;
    fallbackFrom: 'store_header' | 'local' | null;
    logo: ContentLogoConfig | null;
  }> {
    this.assertPlacement(placement);
    const own = await this.logoRepository.findOne({
      where: { placement },
      relations: { imageAsset: true },
    });
    if (own)
      return { placement, configured: true, fallbackFrom: null, logo: own };
    if (placement === 'store_footer') {
      const header = await this.logoRepository.findOne({
        where: { placement: 'store_header' },
        relations: { imageAsset: true },
      });
      return {
        placement,
        configured: false,
        fallbackFrom: header ? 'store_header' : null,
        logo: header,
      };
    }
    return {
      placement,
      configured: false,
      fallbackFrom: placement === 'erp' ? 'local' : null,
      logo: null,
    };
  }

  /**
   * Reemplaza atómicamente el logotipo del portal garantizando:
   * - Validación de formato PNG/SVG y límite de 1 MB.
   * - Sanitización estricta de SVG (bloqueo de scripts, inline handlers, XXE).
   * - Carga en storage y transacción de base de datos con bloqueo pesimista.
   * - Compensación física en storage en caso de rollback.
   * - Limpieza post-commit del asset anterior si no tiene referencias adicionales.
   * - Registro de auditoría.
   */
  async replaceLogo(
    file: Express.Multer.File,
    userContext?: CurrentUserContext,
    placement: LogoPlacement = 'store_header',
  ): Promise<ContentLogoConfig> {
    this.assertPlacement(placement);
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException(
        'El archivo de imagen del logo es requerido y no puede estar vacío.',
      );
    }

    if (file.buffer.length > LOGO_MAX_SIZE_BYTES) {
      throw new BadRequestException(
        `El archivo (${(file.buffer.length / (1024 * 1024)).toFixed(2)} MB) excede el tamaño máximo permitido de 1 MB para el logotipo.`,
      );
    }

    const processed = await this.mediaProcessingService.process(file, {
      allowedMimeTypes: [...LOGO_ALLOWED_MIME_TYPES],
      maxSizeBytes: LOGO_MAX_SIZE_BYTES,
      prefix: LOGO_STORAGE_PREFIX,
    });

    const uploadResult = await this.storagePort.upload(
      file.buffer,
      processed.storageKey,
      processed.mimeType,
    );

    let savedMediaAsset: ContentMediaAsset;
    let previousAssetId: string | null = null;
    let targetLogo: ContentLogoConfig;

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const mediaAssetEntity = queryRunner.manager.create(ContentMediaAsset, {
        storageKey: processed.storageKey,
        publicUrl: uploadResult.publicUrl,
        originalName: processed.originalName,
        mimeType: processed.mimeType,
        extension: processed.extension,
        sizeBytes: processed.sizeBytes,
        checksumSha256: processed.checksumSha256,
        widthPx: processed.widthPx,
        heightPx: processed.heightPx,
      });

      savedMediaAsset = await queryRunner.manager.save(
        ContentMediaAsset,
        mediaAssetEntity,
      );

      const existingLogo = await queryRunner.manager
        .createQueryBuilder(ContentLogoConfig, 'logo')
        .setLock('pessimistic_write')
        .where('logo.placement = :placement', { placement })
        .getOne();

      if (existingLogo) {
        previousAssetId = existingLogo.imageAssetId;
        existingLogo.imageAssetId = savedMediaAsset.id;
        existingLogo.imageAsset = savedMediaAsset;
        existingLogo.updatedAt = new Date();
        targetLogo = await queryRunner.manager.save(
          ContentLogoConfig,
          existingLogo,
        );
      } else {
        const newLogo = queryRunner.manager.create(ContentLogoConfig, {
          singletonKey: LOGO_SINGLETON_KEY,
          placement,
          imageAssetId: savedMediaAsset.id,
          imageAsset: savedMediaAsset,
        });
        targetLogo = await queryRunner.manager.save(ContentLogoConfig, newLogo);
      }

      await queryRunner.commitTransaction();
    } catch (transactionError) {
      await queryRunner.rollbackTransaction();

      try {
        await this.storagePort.delete(processed.storageKey);
      } catch (compensationError) {
        this.logger.error(
          `Fallo en compensación de storage para ${processed.storageKey}: ${compensationError instanceof Error ? compensationError.message : compensationError}`,
        );
      }

      throw transactionError;
    } finally {
      await queryRunner.release();
    }

    if (previousAssetId && previousAssetId !== savedMediaAsset.id) {
      try {
        const canDelete =
          await this.referenceChecker.canDeleteAsset(previousAssetId);
        if (canDelete) {
          await this.referenceChecker.deleteAsset(previousAssetId);
        }
      } catch (cleanupError) {
        this.logger.warn(
          `Limpieza post-reemplazo del asset anterior (${previousAssetId}): ${cleanupError instanceof Error ? cleanupError.message : cleanupError}`,
        );
      }
    }

    await this.auditService.log({
      action: 'REPLACE_LOGO',
      resource: 'content_logo_config',
      resourceId: targetLogo.id,
      userContext,
      previousState: {
        previousAssetId,
      },
      newState: {
        placement,
        newAssetId: savedMediaAsset.id,
        storageKey: processed.storageKey,
        publicUrl: uploadResult.publicUrl,
        mimeType: processed.mimeType,
      },
      metadata: {
        ipAddress: userContext?.ipAddress,
        userId: userContext?.userId,
      },
    });

    return targetLogo;
  }
}
