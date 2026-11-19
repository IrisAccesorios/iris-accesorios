import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { DataSource, IsNull, QueryRunner } from 'typeorm';
import { ContentService } from '../entities/content-service.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';
import { ContentServiceStatus } from '../enums/content-service-status.enum';
import { CreateServiceDto } from '../dto/create-service.dto';
import { UpdateServiceDto } from '../dto/update-service.dto';
import { ContentServiceResponseDto } from '../dto/content-service-response.dto';
import { ReorderServicesDto } from '../dto/reorder-services.dto';
import { PublicContentServiceResponseDto } from '../dto/public-content-service-response.dto';
import { MediaProcessingService } from './media-processing.service';
import { AssetReferenceCheckerService } from './asset-reference-checker.service';
import { AuditService } from './audit.service';
import {
  MEDIA_STORAGE_PORT,
  CONTENT_SERVICE_ALLOWED_MIME_TYPES,
  CONTENT_SERVICE_MAX_SIZE_BYTES,
  CONTENT_SERVICE_STORAGE_PREFIX,
  CONTENT_SERVICE_MIN_POSITION,
  CONTENT_SERVICE_MAX_POSITION,
} from '../constants/content-manager.constants';
import type { MediaStoragePort } from '../interfaces/media-storage.port';
import { CurrentUserContext } from '../interfaces/user-context.interface';
import { ServicePositionNormalizer } from '../utils/service-position-normalizer.util';
import { ProcessedMediaFile } from '../interfaces/upload-options.interface';

@Injectable()
export class ContentServicesAdminService implements OnModuleInit {
  private readonly logger = new Logger(ContentServicesAdminService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly mediaProcessingService: MediaProcessingService,
    @Inject(MEDIA_STORAGE_PORT)
    private readonly storagePort: MediaStoragePort,
    private readonly referenceChecker: AssetReferenceCheckerService,
    private readonly auditService: AuditService,
  ) {}

  onModuleInit() {
    this.referenceChecker.registerReferenceProvider(
      async (assetId: string) => {
        const activeServices = await this.dataSource
          .getRepository(ContentService)
          .find({
            where: {
              imageAssetId: assetId,
              deletedAt: IsNull(),
            },
          });

        return activeServices.map((service) => ({
          sectionName: 'Servicios',
          referenceId: service.id,
          detail: `Servicio "${service.title}" en posición ${service.position} (estado: ${service.status})`,
        }));
      },
    );
  }

  /**
   * Consulta todos los servicios administrativos vigentes (deletedAt IS NULL),
   * con su asset de imagen relacionado y ordenados ascendentemente por posición.
   */
  async findAllAdmin(): Promise<ContentServiceResponseDto[]> {
    const services = await this.dataSource.getRepository(ContentService).find({
      where: { deletedAt: IsNull() },
      relations: { imageAsset: true },
      order: { position: 'ASC' },
    });

    return services.map((s) => ContentServiceResponseDto.fromEntity(s));
  }

  /**
   * Obtiene un servicio específico por ID excluyendo soft-deletes.
   */
  async findById(id: string): Promise<ContentServiceResponseDto> {
    this.validateUUID(id);

    const service = await this.dataSource.getRepository(ContentService).findOne({
      where: { id, deletedAt: IsNull() },
      relations: { imageAsset: true },
    });

    if (!service) {
      throw new NotFoundException(`Servicio con ID ${id} no encontrado.`);
    }

    return ContentServiceResponseDto.fromEntity(service);
  }

  /**
   * Crea un nuevo servicio dentro de una transacción con bloqueo pesimista,
   * asignación/desplazamiento de posición seguro y compensación de storage.
   */
  async create(
    dto: CreateServiceDto,
    file?: Express.Multer.File,
    userContext?: CurrentUserContext,
  ): Promise<ContentServiceResponseDto> {
    if (dto.status === ContentServiceStatus.PUBLISHED) {
      const hasTitle = Boolean(dto.title && dto.title.trim());
      const hasDescription = Boolean(dto.description && dto.description.trim());
      const hasImage = Boolean(file && file.buffer && file.buffer.length > 0);

      if (!hasTitle || !hasDescription || !hasImage) {
        throw new BadRequestException(
          'Un servicio solo puede publicarse si cuenta con título, descripción e imagen',
        );
      }
    }

    let processed: ProcessedMediaFile | null = null;
    let publicUrl: string | null = null;

    if (file && file.buffer && file.buffer.length > 0) {
      processed = await this.mediaProcessingService.process(file, {
        allowedMimeTypes: [...CONTENT_SERVICE_ALLOWED_MIME_TYPES],
        maxSizeBytes: CONTENT_SERVICE_MAX_SIZE_BYTES,
        prefix: CONTENT_SERVICE_STORAGE_PREFIX,
        enforceDimensions: false,
      });

      const uploadResult = await this.storagePort.upload(
        processed.buffer,
        processed.storageKey,
        processed.mimeType,
      );
      publicUrl = uploadResult.publicUrl;
    }

    let savedService: ContentService;

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const activeServices = await queryRunner.manager
        .createQueryBuilder(ContentService, 'service')
        .setLock('pessimistic_write')
        .where('service.deletedAt IS NULL')
        .orderBy('service.position', 'ASC')
        .getMany();

      if (activeServices.length >= CONTENT_SERVICE_MAX_POSITION) {
        throw new ConflictException(
          `Límite máximo de ${CONTENT_SERVICE_MAX_POSITION} servicios alcanzado.`,
        );
      }

      const dummyNew = { id: undefined, position: 0 } as any;
      const { updatedExisting, normalizedNew } =
        ServicePositionNormalizer.normalizeForInsert(
          activeServices,
          dummyNew,
          dto.position,
        );

      const toDisplace = updatedExisting.filter((b) => {
        const orig = activeServices.find((a) => a.id === b.id);
        return orig && orig.position !== b.position;
      });

      if (toDisplace.length > 0) {
        await this.updatePositionsAtomic(
          toDisplace.map((s) => ({ id: s.id!, position: s.position })),
          queryRunner,
        );
      }

      let savedMediaAsset: ContentMediaAsset | null = null;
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

        savedMediaAsset = await queryRunner.manager.save(
          ContentMediaAsset,
          mediaEntity,
        );
      }

      const serviceEntity = queryRunner.manager.create(ContentService, {
        title: dto.title,
        description: dto.description,
        position: normalizedNew.position,
        status: dto.status ?? ContentServiceStatus.DRAFT,
        imageAssetId: savedMediaAsset ? savedMediaAsset.id : null,
      });

      savedService = await queryRunner.manager.save(
        ContentService,
        serviceEntity,
      );
      savedService.imageAsset = savedMediaAsset;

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

    await this.auditService.log({
      action: 'CREATE_SERVICE',
      resource: 'content_service',
      resourceId: savedService.id,
      userContext,
      newState: {
        id: savedService.id,
        title: savedService.title,
        position: savedService.position,
        status: savedService.status,
        imageAssetId: savedService.imageAssetId,
      },
    });

    return ContentServiceResponseDto.fromEntity(savedService);
  }

  /**
   * Actualiza un servicio existente, procesando posible reemplazo o remoción de imagen,
   * reordenando atómicamente si cambió su posición y limpiando assets huérfanos post-commit.
   */
  async update(
    id: string,
    dto: UpdateServiceDto,
    file?: Express.Multer.File,
    userContext?: CurrentUserContext,
  ): Promise<ContentServiceResponseDto> {
    this.validateUUID(id);

    if (
      dto.removeImage === true &&
      file &&
      file.buffer &&
      file.buffer.length > 0
    ) {
      throw new BadRequestException(
        'No se puede enviar un archivo de imagen y solicitar su remoción al mismo tiempo',
      );
    }

    let newProcessed: ProcessedMediaFile | null = null;
    let newPublicUrl: string | null = null;

    if (file && file.buffer && file.buffer.length > 0) {
      newProcessed = await this.mediaProcessingService.process(file, {
        allowedMimeTypes: [...CONTENT_SERVICE_ALLOWED_MIME_TYPES],
        maxSizeBytes: CONTENT_SERVICE_MAX_SIZE_BYTES,
        prefix: CONTENT_SERVICE_STORAGE_PREFIX,
        enforceDimensions: false,
      });

      const uploadResult = await this.storagePort.upload(
        newProcessed.buffer,
        newProcessed.storageKey,
        newProcessed.mimeType,
      );
      newPublicUrl = uploadResult.publicUrl;
    }

    let updatedService: ContentService;
    let previousAssetIdCandidate: string | null = null;
    let previousStateSnapshot: any;

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const activeServices = await queryRunner.manager
        .createQueryBuilder(ContentService, 'service')
        .setLock('pessimistic_write')
        .where('service.deletedAt IS NULL')
        .orderBy('service.position', 'ASC')
        .getMany();

      const target = activeServices.find((s) => s.id === id);
      if (!target) {
        throw new NotFoundException(`Servicio con ID ${id} no encontrado.`);
      }

      previousStateSnapshot = {
        id: target.id,
        title: target.title,
        description: target.description,
        position: target.position,
        status: target.status,
        imageAssetId: target.imageAssetId,
      };

      if (newProcessed && newPublicUrl) {
        const mediaEntity = queryRunner.manager.create(ContentMediaAsset, {
          storageKey: newProcessed.storageKey,
          publicUrl: newPublicUrl,
          originalName: newProcessed.originalName,
          mimeType: newProcessed.mimeType,
          extension: newProcessed.extension,
          sizeBytes: newProcessed.sizeBytes,
          checksumSha256: newProcessed.checksumSha256,
          widthPx: newProcessed.widthPx,
          heightPx: newProcessed.heightPx,
        });

        const savedMedia = await queryRunner.manager.save(
          ContentMediaAsset,
          mediaEntity,
        );

        previousAssetIdCandidate = target.imageAssetId;
        target.imageAssetId = savedMedia.id;
        target.imageAsset = savedMedia;
      } else if (dto.removeImage === true) {
        if (dto.status === ContentServiceStatus.PUBLISHED) {
          throw new BadRequestException(
            'Un servicio solo puede publicarse si cuenta con título, descripción e imagen',
          );
        }

        if (target.status === ContentServiceStatus.PUBLISHED && !dto.status) {
          target.status = ContentServiceStatus.DRAFT;
        }

        previousAssetIdCandidate = target.imageAssetId;
        target.imageAssetId = null;
        target.imageAsset = null;
      }

      const finalStatus = dto.status ?? target.status;
      if (finalStatus === ContentServiceStatus.PUBLISHED) {
        const finalTitle =
          dto.title !== undefined ? dto.title.trim() : target.title?.trim();
        const finalDescription =
          dto.description !== undefined
            ? dto.description.trim()
            : target.description?.trim();
        const hasImage =
          Boolean(newProcessed && newPublicUrl) ||
          (Boolean(target.imageAssetId) && dto.removeImage !== true);

        if (!finalTitle || !finalDescription || !hasImage) {
          throw new BadRequestException(
            'Un servicio solo puede publicarse si cuenta con título, descripción e imagen',
          );
        }
      }

      if (dto.title !== undefined) {
        target.title = dto.title;
      }
      if (dto.description !== undefined) {
        target.description = dto.description;
      }
      if (dto.status !== undefined) {
        target.status = dto.status;
      }

      if (
        dto.position !== undefined &&
        dto.position !== target.position
      ) {
        const reordered = ServicePositionNormalizer.normalizeForReorder(
          activeServices,
          id,
          dto.position,
        );

        const toUpdate = reordered.filter((r) => {
          const orig = activeServices.find((a) => a.id === r.id);
          return orig && orig.position !== r.position;
        });

        if (toUpdate.length > 0) {
          await this.updatePositionsAtomic(
            toUpdate.map((s) => ({ id: s.id!, position: s.position })),
            queryRunner,
          );
        }

        target.position = dto.position;
      }

      updatedService = await queryRunner.manager.save(
        ContentService,
        target,
      );

      if (!updatedService.imageAsset && updatedService.imageAssetId) {
        const loadedAsset = await queryRunner.manager.findOne(
          ContentMediaAsset,
          { where: { id: updatedService.imageAssetId } },
        );
        updatedService.imageAsset = loadedAsset;
      }

      await queryRunner.commitTransaction();
    } catch (transactionError) {
      await queryRunner.rollbackTransaction();

      if (newProcessed) {
        try {
          await this.storagePort.delete(newProcessed.storageKey);
        } catch (compensateError) {
          this.logger.error(
            `Error en compensación durante update: ${compensateError}`,
          );
        }
      }

      throw transactionError;
    } finally {
      await queryRunner.release();
    }

    if (
      previousAssetIdCandidate &&
      previousAssetIdCandidate !== updatedService.imageAssetId
    ) {
      try {
        const canDelete =
          await this.referenceChecker.canDeleteAsset(
            previousAssetIdCandidate,
          );
        if (canDelete) {
          await this.referenceChecker.deleteAsset(
            previousAssetIdCandidate,
          );
        }
      } catch (cleanupError) {
        this.logger.warn(
          `Limpieza diferida del asset anterior (${previousAssetIdCandidate}): ${cleanupError}`,
        );
      }
    }

    await this.auditService.log({
      action: 'UPDATE_SERVICE',
      resource: 'content_service',
      resourceId: updatedService.id,
      userContext,
      previousState: previousStateSnapshot,
      newState: {
        id: updatedService.id,
        title: updatedService.title,
        description: updatedService.description,
        position: updatedService.position,
        status: updatedService.status,
        imageAssetId: updatedService.imageAssetId,
      },
      metadata: {
        statusChanged: previousStateSnapshot.status !== updatedService.status,
        previousStatus: previousStateSnapshot.status,
        newStatus: updatedService.status,
        imageRemoved: dto.removeImage === true,
        imageReplaced: Boolean(newProcessed && newPublicUrl),
        previousAssetId: previousAssetIdCandidate,
        newAssetId: updatedService.imageAssetId,
      },
    });

    return ContentServiceResponseDto.fromEntity(updatedService);
  }

  /**
   * Ejecuta soft-delete del servicio, compacta atómicamente la secuencia de los restantes
   * a 1..N sin tocar la FK del asset y registra auditoría.
   */
  async delete(
    id: string,
    userContext?: CurrentUserContext,
  ): Promise<{ success: boolean; message: string }> {
    this.validateUUID(id);

    let deletedSnapshot: any;

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const activeServices = await queryRunner.manager
        .createQueryBuilder(ContentService, 'service')
        .setLock('pessimistic_write')
        .where('service.deletedAt IS NULL')
        .orderBy('service.position', 'ASC')
        .getMany();

      const target = activeServices.find((s) => s.id === id);
      if (!target) {
        throw new NotFoundException(`Servicio con ID ${id} no encontrado.`);
      }

      deletedSnapshot = {
        id: target.id,
        title: target.title,
        position: target.position,
        status: target.status,
        imageAssetId: target.imageAssetId,
      };

      await queryRunner.manager.update(
        ContentService,
        { id },
        { deletedAt: new Date() },
      );

      const remaining = activeServices.filter((s) => s.id !== id);
      if (remaining.length > 0) {
        const compacted =
          ServicePositionNormalizer.normalizeAfterRemoval(remaining);

        const toUpdate = compacted.filter((c) => {
          const orig = activeServices.find((a) => a.id === c.id);
          return orig && orig.position !== c.position;
        });

        if (toUpdate.length > 0) {
          await this.updatePositionsAtomic(
            toUpdate.map((s) => ({ id: s.id!, position: s.position })),
            queryRunner,
          );
        }
      }

      await queryRunner.commitTransaction();
    } catch (transactionError) {
      await queryRunner.rollbackTransaction();
      throw transactionError;
    } finally {
      await queryRunner.release();
    }

    await this.auditService.log({
      action: 'DELETE_SERVICE',
      resource: 'content_service',
      resourceId: id,
      userContext,
      previousState: deletedSnapshot,
    });

    return {
      success: true,
      message: `Servicio con ID ${id} eliminado correctamente.`,
    };
  }

  /**
   * Reordena en lote los servicios vigentes mediante transacción SERIALIZABLE
   * y actualización en dos fases (Two-Phase Update) para prevenir colisiones en el
   * índice parcial UNIQUE(position) WHERE deleted_at IS NULL.
   */
  async reorderServices(
    dto: ReorderServicesDto,
    userContext?: CurrentUserContext,
  ): Promise<ContentServiceResponseDto[]> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('SERIALIZABLE');

    let previousPositionsMap: { id: string; position: number }[] = [];
    let newPositionsMap: { id: string; position: number }[] = [];

    try {
      const activeServices = await queryRunner.manager
        .createQueryBuilder(ContentService, 'service')
        .setLock('pessimistic_write')
        .where('service.deletedAt IS NULL')
        .orderBy('service.position', 'ASC')
        .getMany();

      const activeIds = new Set(activeServices.map((s) => s.id));

      if (dto.items.length !== activeServices.length) {
        throw new ConflictException(
          `El lote de reordenamiento debe contener exactamente todos los servicios vigentes (${activeServices.length} vigentes, ${dto.items.length} recibidos).`,
        );
      }

      for (const item of dto.items) {
        if (!activeIds.has(item.id)) {
          throw new ConflictException(
            `El servicio con ID ${item.id} no existe en el conjunto de servicios vigentes administrables.`,
          );
        }
      }

      previousPositionsMap = activeServices.map((s) => ({
        id: s.id,
        position: s.position,
      }));
      newPositionsMap = dto.items.map((i) => ({
        id: i.id,
        position: i.position,
      }));

      for (const item of dto.items) {
        await queryRunner.manager
          .createQueryBuilder()
          .update(ContentService)
          .set({ deletedAt: () => 'NOW()' })
          .where('id = :id', { id: item.id })
          .execute();
      }

      for (const item of dto.items) {
        await queryRunner.manager
          .createQueryBuilder()
          .update(ContentService)
          .set({ position: item.position, deletedAt: null })
          .where('id = :id', { id: item.id })
          .execute();
      }

      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }

    await this.auditService.log({
      action: 'REORDER_SERVICES',
      resource: 'content_service',
      userContext,
      previousState: { positions: previousPositionsMap },
      newState: { positions: newPositionsMap },
    });

    return this.findAllAdmin();
  }

  /**
   * Consulta pública de solo lectura:
   * Filtra exclusivamente servicios en estado PUBLISHED y no eliminados (deletedAt IS NULL),
   * ordenados ascendentemente por posición (1..6), cargando los metadatos públicos del asset multimedia.
   */
  async findPublicServices(): Promise<PublicContentServiceResponseDto[]> {
    const services = await this.dataSource.getRepository(ContentService).find({
      where: {
        status: ContentServiceStatus.PUBLISHED,
        deletedAt: IsNull(),
      },
      relations: { imageAsset: true },
      order: { position: 'ASC' },
    });

    return services.map((s) => PublicContentServiceResponseDto.fromEntity(s));
  }

  /**
   * Actualiza posiciones atómicamente en dos fases para evitar colisiones
   * con el índice UNIQUE parcial `uq_content_service_active_position` en PostgreSQL.
   */
  private async updatePositionsAtomic(
    services: { id: string; position: number }[],
    queryRunner: QueryRunner,
  ): Promise<void> {
    if (!services.length) return;

    for (const service of services) {
      await queryRunner.manager
        .createQueryBuilder()
        .update(ContentService)
        .set({ deletedAt: () => 'NOW()' })
        .where('id = :id', { id: service.id })
        .execute();
    }

    for (const service of services) {
      await queryRunner.manager
        .createQueryBuilder()
        .update(ContentService)
        .set({ position: service.position, deletedAt: null })
        .where('id = :id', { id: service.id })
        .execute();
    }
  }

  private validateUUID(id: string): void {
    const isUUID =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        id,
      );
    if (!isUUID) {
      throw new BadRequestException('El ID del servicio debe ser un UUID válido.');
    }
  }
}
