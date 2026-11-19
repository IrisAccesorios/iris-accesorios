import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { ContentHeroBannerRepository } from '../repositories/content-hero-banner.repository';
import { AuditService } from './audit.service';
import { CurrentUserContext } from '../interfaces/user-context.interface';
import { ReorderHeroBannersDto } from '../dto/reorder-hero-banners.dto';
import { HeroBannerResponseDto } from '../dto/hero-banner-response.dto';
import { PublicHeroBannerResponseDto } from '../dto/public-hero-banner-response.dto';
import { ContentHeroBanner } from '../entities/content-hero-banner.entity';
import { HeroBannerPositionNormalizer } from '../utils/hero-banner-position-normalizer.util';

@Injectable()
export class HeroBannerService {
  private readonly logger = new Logger(HeroBannerService.name);

  constructor(
    private readonly heroBannerRepository: ContentHeroBannerRepository,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Elimina lógicamente un Hero Banner (Soft Delete) garantizando:
   * - Cardinalidad mínima (no permitir eliminar si solo queda 1 banner vigente).
   * - Recompactación atómica de posiciones 1..N sin huecos.
   * - Preservación de la Foreign Key al asset multimedia.
   * - Registro de auditoría con orden previo y nuevo.
   */
  async deleteHeroBanner(
    id: string,
    userContext?: CurrentUserContext,
  ): Promise<{ success: boolean; message: string }> {
    const isUUID =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        id,
      );
    if (!isUUID) {
      throw new BadRequestException(
        'El ID del hero banner debe ser un UUID válido.',
      );
    }

    let deletedSnapshot: ContentHeroBanner;
    let compactedRemaining: ContentHeroBanner[] = [];

    await this.heroBannerRepository.runInTransaction(async (queryRunner) => {
      const activeBanners =
        await this.heroBannerRepository.findActiveBannersForUpdate(queryRunner);

      const target = activeBanners.find((b) => b.id === id);
      if (!target) {
        throw new NotFoundException(
          `Hero banner con ID ${id} no encontrado entre los banners vigentes.`,
        );
      }

      if (activeBanners.length <= 1) {
        throw new ConflictException(
          'Operación denegada por regla de cardinalidad mínima: No se puede eliminar el último banner vigente. El portal debe mantener al menos un (1) Hero Banner activo.',
        );
      }

      deletedSnapshot = { ...target };

      await queryRunner.manager.update(
        ContentHeroBanner,
        { id },
        { deletedAt: new Date() },
      );

      const remaining = activeBanners.filter((b) => b.id !== id);
      const compacted =
        HeroBannerPositionNormalizer.normalizeAfterRemoval(remaining);

      await this.heroBannerRepository.updatePositionsAtomic(
        compacted as ContentHeroBanner[],
        queryRunner,
      );

      compactedRemaining = compacted as ContentHeroBanner[];
    });

    await this.auditService.log({
      action: 'DELETE_HERO_BANNER',
      resource: 'content_hero_banner',
      resourceId: id,
      userContext,
      previousState: {
        deletedBannerId: id,
        deletedPosition: deletedSnapshot!.position,
      },
      newState: {
        remainingCount: compactedRemaining.length,
        newOrder: compactedRemaining.map((b) => ({
          id: b.id,
          position: b.position,
        })),
      },
    });

    return {
      success: true,
      message: `Hero banner ${id} eliminado y posiciones recompactadas exitosamente.`,
    };
  }

  /**
   * Reordena en lote los Hero Banners vigentes mediante transacción SERIALIZABLE
   * y actualización en dos fases (Two-Phase Update) para prevenir colisiones en el
   * índice parcial UNIQUE(position) WHERE deleted_at IS NULL.
   */
  async reorderHeroBanners(
    dto: ReorderHeroBannersDto,
    userContext?: CurrentUserContext,
  ): Promise<HeroBannerResponseDto[]> {
    let previousPositionsMap: { id: string; position: number }[] = [];
    let newPositionsMap: { id: string; position: number }[] = [];

    await this.heroBannerRepository.runInTransaction(
      async (queryRunner) => {
        const activeBanners =
          await this.heroBannerRepository.findActiveBannersForUpdate(
            queryRunner,
          );

        const activeIds = new Set(activeBanners.map((b) => b.id));
        const dtoIds = new Set(dto.items.map((item) => item.id));

        if (dto.items.length !== activeBanners.length) {
          throw new ConflictException(
            `El lote de reordenamiento debe contener exactamente todos los banners vigentes (${activeBanners.length} vigentes, ${dto.items.length} recibidos).`,
          );
        }

        for (const item of dto.items) {
          if (!activeIds.has(item.id)) {
            throw new BadRequestException(
              `El banner con ID ${item.id} no existe en el conjunto de banners vigentes administrables.`,
            );
          }
        }

        previousPositionsMap = activeBanners.map((b) => ({
          id: b.id,
          position: b.position,
        })),
        newPositionsMap = dto.items.map((i) => ({
          id: i.id,
          position: i.position,
        }));

        for (const item of dto.items) {
          await queryRunner.manager
            .createQueryBuilder()
            .update(ContentHeroBanner)
            .set({ deletedAt: () => 'NOW()' })
            .where('id = :id', { id: item.id })
            .execute();
        }

        for (const item of dto.items) {
          await queryRunner.manager
            .createQueryBuilder()
            .update(ContentHeroBanner)
            .set({ position: item.position, deletedAt: null })
            .where('id = :id', { id: item.id })
            .execute();
        }
      },
      'SERIALIZABLE',
    );

    await this.auditService.log({
      action: 'REORDER_HERO_BANNERS',
      resource: 'content_hero_banner',
      userContext,
      previousState: { positions: previousPositionsMap },
      newState: { positions: newPositionsMap },
    });

    const updated = await this.heroBannerRepository.findAllAdmin();
    return updated.map((b) => HeroBannerResponseDto.fromEntity(b));
  }

  /**
   * Consulta pública de solo lectura:
   * Filtra únicamente banners activos (is_active = true) y no eliminados (deleted_at IS NULL),
   * ordenados ascendentemente por posición (1..N).
   */
  async findPublicHeroBanners(): Promise<PublicHeroBannerResponseDto[]> {
    const banners = await this.heroBannerRepository.findActivePublic();
    return banners.map((b) => PublicHeroBannerResponseDto.fromEntity(b));
  }
}
