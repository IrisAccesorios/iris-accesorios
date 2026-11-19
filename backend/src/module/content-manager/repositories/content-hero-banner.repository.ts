import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, QueryRunner, IsNull } from 'typeorm';
import type { IsolationLevel } from 'typeorm/driver/types/IsolationLevel';
import { ContentHeroBanner } from '../entities/content-hero-banner.entity';

@Injectable()
export class ContentHeroBannerRepository {
  constructor(
    @InjectRepository(ContentHeroBanner)
    private readonly repository: Repository<ContentHeroBanner>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Listado completo para el panel administrativo excluyendo registros soft-deleted,
   * ordenado ascendentemente por posición e incluyendo la relación con el asset multimedia.
   */
  async findAllAdmin(): Promise<ContentHeroBanner[]> {
    return this.repository.find({
      where: { deletedAt: IsNull() },
      relations: { imageAsset: true, mobileImageAsset: true },
      order: { position: 'ASC' },
    });
  }

  /**
   * Listado público optimizado para el portal/e-commerce:
   * solo banners activos (is_active = true) y no eliminados (deleted_at IS NULL),
   * ordenados por posición.
   */
  async findActivePublic(): Promise<ContentHeroBanner[]> {
    return this.repository.find({
      where: {
        isActive: true,
        deletedAt: IsNull(),
      },
      relations: { imageAsset: true, mobileImageAsset: true },
      order: { position: 'ASC' },
    });
  }

  /**
   * Obtiene el conjunto de banners vigentes dentro de una transacción activa
   * aplicando un bloqueo pesimista de escritura (PESSIMISTIC_WRITE / SELECT ... FOR UPDATE).
   * Previene condiciones de carrera durante reordenamientos o validación de cardinalidad.
   */
  async findActiveBannersForUpdate(
    queryRunner: QueryRunner,
  ): Promise<ContentHeroBanner[]> {
    return queryRunner.manager
      .createQueryBuilder(ContentHeroBanner, 'banner')
      .setLock('pessimistic_write')
      .where('banner.deletedAt IS NULL')
      .orderBy('banner.position', 'ASC')
      .getMany();
  }

  /**
   * Busca un banner por su UUID (excluyendo soft-deleted).
   */
  async findById(
    id: string,
    queryRunner?: QueryRunner,
  ): Promise<ContentHeroBanner | null> {
    const manager = queryRunner ? queryRunner.manager : this.repository.manager;
    return manager.findOne(ContentHeroBanner, {
      where: { id, deletedAt: IsNull() },
      relations: { imageAsset: true, mobileImageAsset: true },
    });
  }

  /**
   * Persiste o actualiza un banner dentro o fuera de una transacción.
   */
  async save(
    banner: ContentHeroBanner,
    queryRunner?: QueryRunner,
  ): Promise<ContentHeroBanner> {
    const manager = queryRunner ? queryRunner.manager : this.repository.manager;
    return manager.save(ContentHeroBanner, banner);
  }

  /**
   * Actualiza atómicamente las posiciones de los banners evitando colisiones
   * con el índice UNIQUE parcial `uq_hero_banner_active_position` en PostgreSQL.
   */
  async updatePositionsAtomic(
    banners: ContentHeroBanner[],
    queryRunner: QueryRunner,
  ): Promise<void> {
    if (!banners.length) return;

    for (const banner of banners) {
      await queryRunner.manager
        .createQueryBuilder()
        .update(ContentHeroBanner)
        .set({ deletedAt: () => 'NOW()' })
        .where('id = :id', { id: banner.id })
        .execute();
    }

    for (const banner of banners) {
      await queryRunner.manager
        .createQueryBuilder()
        .update(ContentHeroBanner)
        .set({ position: banner.position, deletedAt: null })
        .where('id = :id', { id: banner.id })
        .execute();
    }
  }

  /**
   * Ejecuta un soft-delete de un banner dentro de una transacción.
   */
  async softDelete(id: string, queryRunner?: QueryRunner): Promise<void> {
    const manager = queryRunner ? queryRunner.manager : this.repository.manager;
    await manager.update(
      ContentHeroBanner,
      { id },
      { deletedAt: new Date() },
    );
  }

  /**
   * Encuentra todos los banners activos asociados a un asset multimedia específico.
   */
  async findByAssetId(assetId: string): Promise<ContentHeroBanner[]> {
    return this.repository.find({
      where: [
        { imageAssetId: assetId, deletedAt: IsNull() },
        { mobileImageAssetId: assetId, deletedAt: IsNull() },
      ],
    });
  }

  /**
   * Cuenta la cantidad de banners activos asociados a un asset.
   */
  async countActiveByAssetId(assetId: string): Promise<number> {
    return this.repository.count({
      where: [
        { imageAssetId: assetId, deletedAt: IsNull() },
        { mobileImageAssetId: assetId, deletedAt: IsNull() },
      ],
    });
  }

  /**
   * Estrategia transaccional reutilizable:
   * Gestiona el ciclo de vida completo de un QueryRunner (connect, startTransaction,
   * commit/rollback y release) garantizando atomicidad y aislamiento riguroso.
   */
  async runInTransaction<T>(
    operation: (queryRunner: QueryRunner) => Promise<T>,
    isolationLevel: IsolationLevel = 'READ COMMITTED',
  ): Promise<T> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction(isolationLevel);

    try {
      const result = await operation(queryRunner);
      await queryRunner.commitTransaction();
      return result;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
