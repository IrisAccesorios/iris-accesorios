import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { MEDIA_STORAGE_PORT } from '../constants/content-manager.constants';
import type { MediaStoragePort } from '../interfaces/media-storage.port';
import { MediaProcessingService } from './media-processing.service';
import { AssetReferenceCheckerService } from './asset-reference-checker.service';
import { UploadOptions } from '../interfaces/upload-options.interface';

@Injectable()
export class ContentMediaService {
  private readonly logger = new Logger(ContentMediaService.name);

  constructor(
    @InjectRepository(ContentMediaAsset)
    private readonly mediaAssetRepository: Repository<ContentMediaAsset>,

    @Inject(MEDIA_STORAGE_PORT)
    private readonly storagePort: MediaStoragePort,

    private readonly mediaProcessingService: MediaProcessingService,
    private readonly referenceCheckerService: AssetReferenceCheckerService,
  ) { }

  /**
   * Sube un asset procesando metadatos y aplicando compensación si la persistencia en base de datos falla.
   */
  async uploadAsset(
    file: Express.Multer.File,
    options?: UploadOptions,
  ): Promise<ContentMediaAsset> {
    const processed = await this.mediaProcessingService.process(file, options);

    const { publicUrl } = await this.storagePort.upload(
      processed.buffer,
      processed.storageKey,
      processed.mimeType,
    );

    try {
      const mediaAsset = this.mediaAssetRepository.create({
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

      return await this.mediaAssetRepository.save(mediaAsset);
    } catch (dbError) {
      this.logger.error(
        `Fallo al persistir en BD para ${processed.storageKey}. Ejecutando compensación en storage...`,
        dbError instanceof Error ? dbError.stack : dbError,
      );

      try {
        await this.storagePort.delete(processed.storageKey);
      } catch (compensationError) {
        this.logger.error(
          `Error en compensación de storage para ${processed.storageKey}: ${compensationError instanceof Error ? compensationError.message : compensationError}`,
        );
      }

      throw dbError;
    }
  }

  async findById(id: string): Promise<ContentMediaAsset> {
    const asset = await this.mediaAssetRepository.findOne({
      where: { id },
    });

    if (!asset) {
      throw new NotFoundException(
        `El asset multimedia con ID '${id}' no fue encontrado.`,
      );
    }

    return asset;
  }

  async findAll(query: {
    page?: number;
    limit?: number;
    search?: string;
    mimeType?: string;
    extension?: string;
    sortBy?: string;
    order?: 'ASC' | 'DESC';
  }): Promise<{
    data: ContentMediaAsset[];
    meta: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }> {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? Math.min(query.limit, 100) : 20;
    const skip = (page - 1) * limit;

    const qb = this.mediaAssetRepository.createQueryBuilder('asset');

    if (query.mimeType) {
      qb.andWhere('asset.mimeType ILIKE :mimeType', {
        mimeType: `%${query.mimeType}%`,
      });
    }

    if (query.extension) {
      qb.andWhere('asset.extension = :extension', {
        extension: query.extension.toLowerCase(),
      });
    }

    if (query.search) {
      qb.andWhere(
        '(asset.originalName ILIKE :search OR asset.storageKey ILIKE :search)',
        { search: `%${query.search}%` },
      );
    }

    const sortColumn = query.sortBy || 'createdAt';
    const sortOrder = query.order || 'DESC';
    qb.orderBy(`asset.${sortColumn}`, sortOrder);

    qb.skip(skip).take(limit);

    const [data, total] = await qb.getManyAndCount();

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async deleteAsset(
    id: string,
  ): Promise<{ success: boolean; id: string; message: string }> {
    return this.referenceCheckerService.deleteAsset(id);
  }
}
