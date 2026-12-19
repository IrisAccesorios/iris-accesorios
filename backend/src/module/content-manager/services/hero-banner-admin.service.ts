import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { ContentHeroBannerRepository } from '../repositories/content-hero-banner.repository';
import { MediaProcessingService } from './media-processing.service';
import { AssetReferenceCheckerService } from './asset-reference-checker.service';
import { AuditService } from './audit.service';
import { MEDIA_STORAGE_PORT } from '../constants/content-manager.constants';
import type { MediaStoragePort } from '../interfaces/media-storage.port';
import { CurrentUserContext } from '../interfaces/user-context.interface';
import { CreateHeroBannerDto } from '../dto/create-hero-banner.dto';
import { UpdateHeroBannerDto } from '../dto/update-hero-banner.dto';
import { HeroBannerResponseDto } from '../dto/hero-banner-response.dto';
import { ContentHeroBanner } from '../entities/content-hero-banner.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { HeroBannerPositionNormalizer } from '../utils/hero-banner-position-normalizer.util';
import { ProcessedMediaFile } from '../interfaces/upload-options.interface';

@Injectable()
export class HeroBannerAdminService implements OnModuleInit {
  private readonly logger = new Logger(HeroBannerAdminService.name);

  constructor(
    private readonly heroBannerRepository: ContentHeroBannerRepository,
    private readonly mediaProcessingService: MediaProcessingService,
    @Inject(MEDIA_STORAGE_PORT)
    private readonly storagePort: MediaStoragePort,
    private readonly referenceChecker: AssetReferenceCheckerService,
    private readonly auditService: AuditService,
  ) {}

  onModuleInit() {
    this.referenceChecker.registerReferenceProvider(async (assetId: string) => {
      const activeBanners =
        await this.heroBannerRepository.findByAssetId(assetId);
      return activeBanners.map((banner) => ({
        sectionName: 'Hero',
        referenceId: banner.id,
        detail: `Hero Banner en posición ${banner.position} (activo: ${banner.isActive})`,
      }));
    });
  }

  /**
   * Crea un nuevo Hero Banner validando archivo, subiendo al storage,
   * asignando posición de forma transaccional y registrando auditoría.
   */
  async create(
    dto: CreateHeroBannerDto,
    file: Express.Multer.File,
    userContext?: CurrentUserContext,
    mobileFile?: Express.Multer.File,
  ): Promise<HeroBannerResponseDto> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException(
        'El archivo de imagen es obligatorio para crear un Hero Banner.',
      );
    }

    const processed = await this.mediaProcessingService.process(file, {
      allowedMimeTypes: ['image/jpeg', 'image/png'],
      maxSizeBytes: 2 * 1024 * 1024,
      prefix: 'content/hero-banners',
      enforceDimensions: true,
    });

    if (processed.widthPx && processed.heightPx) {
      const ratio = processed.widthPx / processed.heightPx;
      if (ratio < 1.0) {
        throw new BadRequestException(
          `La imagen del Hero Banner debe tener orientación horizontal (landscape) o ratio panorámico. Dimensiones recibidas: ${processed.widthPx}x${processed.heightPx}px (ratio ${ratio.toFixed(2)}).`,
        );
      }
    }

    if (mobileFile && dto.mobileImageAssetId) {
      throw new BadRequestException(
        'Seleccione mobileFile o mobileImageAssetId, no ambos',
      );
    }

    const processedMobile = mobileFile
      ? await this.mediaProcessingService.process(mobileFile, {
          allowedMimeTypes: ['image/jpeg', 'image/png'],
          maxSizeBytes: 2 * 1024 * 1024,
          prefix: 'content/hero-banners/mobile',
          enforceDimensions: true,
        })
      : null;

    const { publicUrl } = await this.storagePort.upload(
      processed.buffer,
      processed.storageKey,
      processed.mimeType,
    );

    let mobilePublicUrl: string | null = null;
    try {
      if (processedMobile) {
        mobilePublicUrl = (
          await this.storagePort.upload(
            processedMobile.buffer,
            processedMobile.storageKey,
            processedMobile.mimeType,
          )
        ).publicUrl;
      }
    } catch (error) {
      await this.storagePort.delete(processed.storageKey);
      throw error;
    }

    let savedBanner: ContentHeroBanner;

    try {
      savedBanner = await this.heroBannerRepository.runInTransaction(
        async (queryRunner) => {
          const activeBanners =
            await this.heroBannerRepository.findActiveBannersForUpdate(
              queryRunner,
            );

          if (
            activeBanners.length >=
            HeroBannerPositionNormalizer.MAX_HERO_BANNERS
          ) {
            throw new ConflictException(
              `No se pueden registrar más de ${HeroBannerPositionNormalizer.MAX_HERO_BANNERS} hero banners activos simultáneamente.`,
            );
          }

          const dummyNew = { id: undefined, position: 0 } as any;
          const { updatedExisting, normalizedNew } =
            HeroBannerPositionNormalizer.normalizeForInsert(
              activeBanners,
              dummyNew,
              dto.position,
            );

          const hasDisplaced = updatedExisting.some((b) => {
            const orig = activeBanners.find((a) => a.id === b.id);
            return orig && orig.position !== b.position;
          });

          if (hasDisplaced) {
            await this.heroBannerRepository.updatePositionsAtomic(
              updatedExisting as ContentHeroBanner[],
              queryRunner,
            );
          }

          const mediaAsset = queryRunner.manager.create(ContentMediaAsset, {
            storageKey: processed.storageKey,
            originalName: processed.originalName,
            mimeType: processed.mimeType,
            extension: processed.extension,
            sizeBytes: processed.sizeBytes,
            widthPx: processed.widthPx,
            heightPx: processed.heightPx,
            publicUrl,
            checksumSha256: processed.checksumSha256,
          });
          const savedMedia = await queryRunner.manager.save(
            ContentMediaAsset,
            mediaAsset,
          );

          let mobileAsset: ContentMediaAsset | null = null;
          if (processedMobile && mobilePublicUrl) {
            mobileAsset = await queryRunner.manager.save(
              ContentMediaAsset,
              queryRunner.manager.create(ContentMediaAsset, {
                storageKey: processedMobile.storageKey,
                originalName: processedMobile.originalName,
                mimeType: processedMobile.mimeType,
                extension: processedMobile.extension,
                sizeBytes: processedMobile.sizeBytes,
                widthPx: processedMobile.widthPx,
                heightPx: processedMobile.heightPx,
                publicUrl: mobilePublicUrl,
                checksumSha256: processedMobile.checksumSha256,
              }),
            );
          } else if (dto.mobileImageAssetId) {
            mobileAsset = await queryRunner.manager.findOne(ContentMediaAsset, {
              where: { id: dto.mobileImageAssetId },
            });
            if (
              !mobileAsset ||
              !['image/jpeg', 'image/png'].includes(mobileAsset.mimeType)
            ) {
              throw new BadRequestException(
                'mobileImageAssetId no corresponde a una imagen válida',
              );
            }
          }

          const banner = queryRunner.manager.create(ContentHeroBanner, {
            imageAssetId: savedMedia.id,
            mobileImageAssetId: mobileAsset?.id ?? null,
            link: dto.link?.trim() ? dto.link.trim() : null,
            position: normalizedNew.position,
            isActive: dto.isActive !== undefined ? dto.isActive : true,
          });

          const persisted = await queryRunner.manager.save(
            ContentHeroBanner,
            banner,
          );
          persisted.imageAsset = savedMedia;
          persisted.mobileImageAsset = mobileAsset;
          return persisted;
        },
      );
    } catch (dbError) {
      try {
        await this.storagePort.delete(processed.storageKey);
      } catch (compensateError) {
        this.logger.error(
          `Error en compensación al eliminar asset ${processed.storageKey}: ${compensateError}`,
        );
      }
      if (processedMobile) {
        try {
          await this.storagePort.delete(processedMobile.storageKey);
        } catch (error) {
          this.logger.warn(`No se pudo compensar asset móvil: ${error}`);
        }
      }
      throw dbError;
    }

    await this.auditService.log({
      action: 'CREATE_HERO_BANNER',
      resource: 'content_hero_banner',
      resourceId: savedBanner.id,
      userContext,
      newState: {
        id: savedBanner.id,
        position: savedBanner.position,
        isActive: savedBanner.isActive,
        link: savedBanner.link,
        imageAssetId: savedBanner.imageAssetId,
        mobileImageAssetId: savedBanner.mobileImageAssetId,
      },
    });

    return HeroBannerResponseDto.fromEntity(savedBanner);
  }

  /**
   * Actualiza propiedades parciales, reemplaza imagen si se adjunta,
   * y efectúa reordenamiento seguro en caso de solicitar cambio de posición.
   */
  async update(
    id: string,
    dto: UpdateHeroBannerDto,
    file?: Express.Multer.File,
    userContext?: CurrentUserContext,
    mobileFile?: Express.Multer.File,
  ): Promise<HeroBannerResponseDto> {
    const isUUID =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        id,
      );
    if (!isUUID) {
      throw new BadRequestException(
        'El ID del hero banner debe ser un UUID válido.',
      );
    }

    let newProcessed: ProcessedMediaFile | null = null;
    let newPublicUrl: string | null = null;
    if (mobileFile && dto.mobileImageAssetId !== undefined) {
      throw new BadRequestException(
        'Seleccione mobileFile o mobileImageAssetId, no ambos',
      );
    }
    if (file && dto.imageAssetId) {
      throw new BadRequestException('Seleccione file o imageAssetId, no ambos');
    }
    const newMobileProcessed = mobileFile
      ? await this.mediaProcessingService.process(mobileFile, {
          allowedMimeTypes: ['image/jpeg', 'image/png'],
          maxSizeBytes: 2 * 1024 * 1024,
          prefix: 'content/hero-banners/mobile',
          enforceDimensions: true,
        })
      : null;
    let newMobilePublicUrl: string | null = null;

    if (file && file.buffer && file.buffer.length > 0) {
      newProcessed = await this.mediaProcessingService.process(file, {
        allowedMimeTypes: ['image/jpeg', 'image/png'],
        maxSizeBytes: 2 * 1024 * 1024,
        prefix: 'content/hero-banners',
        enforceDimensions: true,
      });

      if (newProcessed.widthPx && newProcessed.heightPx) {
        const ratio = newProcessed.widthPx / newProcessed.heightPx;
        if (ratio < 1.0) {
          throw new BadRequestException(
            `La imagen del Hero Banner debe tener orientación horizontal (landscape) o ratio panorámico. Dimensiones: ${newProcessed.widthPx}x${newProcessed.heightPx}px (ratio ${ratio.toFixed(2)}).`,
          );
        }
      }

      const uploadRes = await this.storagePort.upload(
        newProcessed.buffer,
        newProcessed.storageKey,
        newProcessed.mimeType,
      );
      newPublicUrl = uploadRes.publicUrl;
    }

    try {
      if (newMobileProcessed) {
        newMobilePublicUrl = (
          await this.storagePort.upload(
            newMobileProcessed.buffer,
            newMobileProcessed.storageKey,
            newMobileProcessed.mimeType,
          )
        ).publicUrl;
      }
    } catch (error) {
      if (newProcessed) await this.storagePort.delete(newProcessed.storageKey);
      throw error;
    }

    let updatedBanner: ContentHeroBanner;
    let oldAssetIdCandidate: string | null = null;
    let oldMobileAssetIdCandidate: string | null = null;
    let previousStateSnapshot: any;

    try {
      const result = await this.heroBannerRepository.runInTransaction(
        async (queryRunner) => {
          const activeBanners =
            await this.heroBannerRepository.findActiveBannersForUpdate(
              queryRunner,
            );
          const targetBanner = activeBanners.find((b) => b.id === id);

          if (!targetBanner) {
            throw new NotFoundException(
              `Hero banner con ID ${id} no encontrado.`,
            );
          }

          previousStateSnapshot = {
            id: targetBanner.id,
            link: targetBanner.link,
            position: targetBanner.position,
            isActive: targetBanner.isActive,
            imageAssetId: targetBanner.imageAssetId,
            mobileImageAssetId: targetBanner.mobileImageAssetId,
          };

          if (newProcessed && newPublicUrl) {
            const mediaAsset = queryRunner.manager.create(ContentMediaAsset, {
              storageKey: newProcessed.storageKey,
              originalName: newProcessed.originalName,
              mimeType: newProcessed.mimeType,
              extension: newProcessed.extension,
              sizeBytes: newProcessed.sizeBytes,
              widthPx: newProcessed.widthPx,
              heightPx: newProcessed.heightPx,
              publicUrl: newPublicUrl,
              checksumSha256: newProcessed.checksumSha256,
            });
            const savedMedia = await queryRunner.manager.save(
              ContentMediaAsset,
              mediaAsset,
            );

            oldAssetIdCandidate = targetBanner.imageAssetId;
            targetBanner.imageAssetId = savedMedia.id;
            targetBanner.imageAsset = savedMedia;
          }

          if (!newProcessed && dto.imageAssetId) {
            const desktopAsset = await queryRunner.manager.findOne(
              ContentMediaAsset,
              {
                where: { id: dto.imageAssetId },
              },
            );
            if (
              !desktopAsset ||
              !['image/jpeg', 'image/png'].includes(desktopAsset.mimeType)
            ) {
              throw new BadRequestException(
                'imageAssetId no corresponde a imagen válida',
              );
            }
            oldAssetIdCandidate = targetBanner.imageAssetId;
            targetBanner.imageAssetId = desktopAsset.id;
            targetBanner.imageAsset = desktopAsset;
          }

          if (newMobileProcessed && newMobilePublicUrl) {
            const mobileAsset = await queryRunner.manager.save(
              ContentMediaAsset,
              queryRunner.manager.create(ContentMediaAsset, {
                storageKey: newMobileProcessed.storageKey,
                originalName: newMobileProcessed.originalName,
                mimeType: newMobileProcessed.mimeType,
                extension: newMobileProcessed.extension,
                sizeBytes: newMobileProcessed.sizeBytes,
                widthPx: newMobileProcessed.widthPx,
                heightPx: newMobileProcessed.heightPx,
                publicUrl: newMobilePublicUrl,
                checksumSha256: newMobileProcessed.checksumSha256,
              }),
            );
            oldMobileAssetIdCandidate = targetBanner.mobileImageAssetId;
            targetBanner.mobileImageAssetId = mobileAsset.id;
            targetBanner.mobileImageAsset = mobileAsset;
          } else if (dto.mobileImageAssetId !== undefined) {
            const mobileAsset = dto.mobileImageAssetId
              ? await queryRunner.manager.findOne(ContentMediaAsset, {
                  where: { id: dto.mobileImageAssetId },
                })
              : null;
            if (
              dto.mobileImageAssetId &&
              (!mobileAsset ||
                !['image/jpeg', 'image/png'].includes(mobileAsset.mimeType))
            ) {
              throw new BadRequestException(
                'mobileImageAssetId no corresponde a imagen válida',
              );
            }
            oldMobileAssetIdCandidate = targetBanner.mobileImageAssetId;
            targetBanner.mobileImageAssetId = mobileAsset?.id ?? null;
            targetBanner.mobileImageAsset = mobileAsset;
          }

          if (dto.link !== undefined) {
            targetBanner.link = dto.link.trim() ? dto.link.trim() : null;
          }
          if (dto.isActive !== undefined) {
            targetBanner.isActive = dto.isActive;
          }

          if (
            dto.position !== undefined &&
            dto.position !== targetBanner.position
          ) {
            const reordered = HeroBannerPositionNormalizer.normalizeForReorder(
              activeBanners,
              id,
              dto.position,
            );

            await this.heroBannerRepository.updatePositionsAtomic(
              reordered,
              queryRunner,
            );
            targetBanner.position = dto.position;
          }

          const saved = await queryRunner.manager.save(
            ContentHeroBanner,
            targetBanner,
          );

          if (
            !saved.imageAsset ||
            (saved.mobileImageAssetId && !saved.mobileImageAsset)
          ) {
            const loaded = await queryRunner.manager.findOne(
              ContentHeroBanner,
              {
                where: { id: saved.id },
                relations: { imageAsset: true, mobileImageAsset: true },
              },
            );
            if (loaded?.imageAsset) {
              saved.imageAsset = loaded.imageAsset;
            }
            if (loaded) saved.mobileImageAsset = loaded.mobileImageAsset;
          }

          return { banner: saved, oldAssetId: oldAssetIdCandidate };
        },
      );

      updatedBanner = result.banner;
      oldAssetIdCandidate = result.oldAssetId;
    } catch (error) {
      if (newProcessed) {
        try {
          await this.storagePort.delete(newProcessed.storageKey);
        } catch (compensateError) {
          this.logger.error(
            `Error en compensación de storage durante update: ${compensateError}`,
          );
        }
      }
      if (newMobileProcessed) {
        try {
          await this.storagePort.delete(newMobileProcessed.storageKey);
        } catch (cleanupError) {
          this.logger.warn(
            `No se pudo compensar imagen móvil: ${cleanupError}`,
          );
        }
      }
      throw error;
    }

    if (oldAssetIdCandidate) {
      try {
        const canDelete =
          await this.referenceChecker.canDeleteAsset(oldAssetIdCandidate);
        if (canDelete) {
          await this.referenceChecker.deleteAsset(oldAssetIdCandidate);
        }
      } catch (cleanupError) {
        this.logger.warn(
          `Limpieza diferida del asset anterior ${oldAssetIdCandidate}: ${cleanupError}`,
        );
      }
    }

    if (
      oldMobileAssetIdCandidate &&
      oldMobileAssetIdCandidate !== updatedBanner.mobileImageAssetId
    ) {
      try {
        if (
          await this.referenceChecker.canDeleteAsset(oldMobileAssetIdCandidate)
        ) {
          await this.referenceChecker.deleteAsset(oldMobileAssetIdCandidate);
        }
      } catch (cleanupError) {
        this.logger.warn(
          `Limpieza diferida de imagen móvil ${String(oldMobileAssetIdCandidate)}: ${String(cleanupError)}`,
        );
      }
    }

    await this.auditService.log({
      action: 'UPDATE_HERO_BANNER',
      resource: 'content_hero_banner',
      resourceId: id,
      userContext,
      previousState: previousStateSnapshot,
      newState: {
        id: updatedBanner.id,
        link: updatedBanner.link,
        position: updatedBanner.position,
        isActive: updatedBanner.isActive,
        imageAssetId: updatedBanner.imageAssetId,
        mobileImageAssetId: updatedBanner.mobileImageAssetId,
      },
    });

    return HeroBannerResponseDto.fromEntity(updatedBanner);
  }

  /**
   * Listado para panel administrativo excluyendo soft-deleted,
   * ordenado por position ASC con relación de imagen incluida.
   */
  async findAllAdmin(): Promise<HeroBannerResponseDto[]> {
    const banners = await this.heroBannerRepository.findAllAdmin();
    return banners.map((b) => HeroBannerResponseDto.fromEntity(b));
  }

  /**
   * Obtiene un banner por su ID.
   */
  async findById(id: string): Promise<HeroBannerResponseDto> {
    const banner = await this.heroBannerRepository.findById(id);
    if (!banner) {
      throw new NotFoundException(`Hero banner con ID ${id} no encontrado.`);
    }
    return HeroBannerResponseDto.fromEntity(banner);
  }

  /**
   * Elimina un banner (soft-delete) y recompacta atómicamente la secuencia de posiciones restantes.
   */
  async delete(
    id: string,
    userContext?: CurrentUserContext,
  ): Promise<{ success: boolean; message: string }> {
    let assetIdCandidate: string | null = null;
    let mobileAssetIdCandidate: string | null = null;
    let deletedSnapshot: any;

    await this.heroBannerRepository.runInTransaction(async (queryRunner) => {
      const activeBanners =
        await this.heroBannerRepository.findActiveBannersForUpdate(queryRunner);
      const target = activeBanners.find((b) => b.id === id);

      if (!target) {
        throw new NotFoundException(`Hero banner con ID ${id} no encontrado.`);
      }

      deletedSnapshot = { ...target };
      assetIdCandidate = target.imageAssetId;
      mobileAssetIdCandidate = target.mobileImageAssetId;

      await this.heroBannerRepository.softDelete(id, queryRunner);

      const remaining = activeBanners.filter((b) => b.id !== id);
      if (remaining.length > 0) {
        const compacted =
          HeroBannerPositionNormalizer.normalizeAfterRemoval(remaining);
        await this.heroBannerRepository.updatePositionsAtomic(
          compacted,
          queryRunner,
        );
      }
    });

    if (assetIdCandidate) {
      try {
        const canDelete =
          await this.referenceChecker.canDeleteAsset(assetIdCandidate);
        if (canDelete) {
          await this.referenceChecker.deleteAsset(assetIdCandidate);
        }
      } catch (cleanupError) {
        this.logger.warn(
          `Limpieza post-delete del asset ${String(assetIdCandidate)}: ${String(cleanupError)}`,
        );
      }
    }

    if (mobileAssetIdCandidate && mobileAssetIdCandidate !== assetIdCandidate) {
      try {
        if (
          await this.referenceChecker.canDeleteAsset(mobileAssetIdCandidate)
        ) {
          await this.referenceChecker.deleteAsset(mobileAssetIdCandidate);
        }
      } catch (cleanupError) {
        this.logger.warn(
          `Limpieza post-delete del asset móvil ${String(mobileAssetIdCandidate)}: ${String(cleanupError)}`,
        );
      }
    }

    await this.auditService.log({
      action: 'DELETE_HERO_BANNER',
      resource: 'content_hero_banner',
      resourceId: id,
      userContext,
      previousState: deletedSnapshot,
    });

    return {
      success: true,
      message: `Hero banner ${id} eliminado y posiciones recompactadas exitosamente.`,
    };
  }
}
