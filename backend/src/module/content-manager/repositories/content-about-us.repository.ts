import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, QueryRunner } from 'typeorm';
import type { IsolationLevel } from 'typeorm/driver/types/IsolationLevel';
import { ContentAboutUsPage } from '../entities/content-about-us-page.entity';
import { ContentAboutUsBlock } from '../entities/content-about-us-block.entity';
import { AboutUsBlockType } from '../enums/about-us.enum';
import { AboutUsPageResponseDto } from '../dto/about-us-response.dto';

@Injectable()
export class ContentAboutUsRepository {
  constructor(
    @InjectRepository(ContentAboutUsPage)
    private readonly pageRepository: Repository<ContentAboutUsPage>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Carga la página singleton uniendo los 3 bloques y sus assets multimedia relacionados.
   * Valida estrictamente la integridad de los bloques HISTORY, MISSION y VISION.
   */
  async findPageWithBlocks(
    queryRunner?: QueryRunner,
  ): Promise<ContentAboutUsPage> {
    const manager = queryRunner
      ? queryRunner.manager
      : this.pageRepository.manager;

    const page = await manager.findOne(ContentAboutUsPage, {
      where: { singletonKey: 1 },
      relations: {
        blocks: {
          draftImageAsset: true,
          publishedImageAsset: true,
        },
      },
    });

    if (!page) {
      throw new InternalServerErrorException(
        'Inconsistencia en la configuración de Sobre Nosotros: se esperan exactamente los 3 bloques predefinidos',
      );
    }

    this.validateBlocksIntegrity(page.blocks);

    return page;
  }

  /**
   * Obtiene la página singleton y sus 3 bloques aplicando bloqueo pesimista de escritura
   * (pessimistic_write / FOR UPDATE) para operaciones atómicas de publicación o edición.
   */
  async findPageForUpdate(
    queryRunner: QueryRunner,
  ): Promise<ContentAboutUsPage> {
    const page = await queryRunner.manager
      .createQueryBuilder(ContentAboutUsPage, 'page')
      .setLock('pessimistic_write', undefined, ['page'])
      .leftJoinAndSelect('page.blocks', 'block')
      .leftJoinAndSelect('block.draftImageAsset', 'draftImageAsset')
      .leftJoinAndSelect('block.publishedImageAsset', 'publishedImageAsset')
      .where('page.singletonKey = :singletonKey', { singletonKey: 1 })
      .getOne();

    if (!page) {
      throw new InternalServerErrorException(
        'Inconsistencia en la configuración de Sobre Nosotros: se esperan exactamente los 3 bloques predefinidos',
      );
    }

    this.validateBlocksIntegrity(page.blocks);

    return page;
  }

  /**
   * Valida que existan exactamente 3 bloques y que correspondan a HISTORY, MISSION y VISION.
   */
  validateBlocksIntegrity(blocks: ContentAboutUsBlock[]): void {
    if (!blocks || blocks.length !== 3) {
      throw new InternalServerErrorException(
        'Inconsistencia en la configuración de Sobre Nosotros: se esperan exactamente los 3 bloques predefinidos',
      );
    }

    const expectedTypes = new Set<AboutUsBlockType>([
      AboutUsBlockType.HISTORY,
      AboutUsBlockType.MISSION,
      AboutUsBlockType.VISION,
    ]);

    const foundTypes = new Set(blocks.map((b) => b.type));

    if (
      foundTypes.size !== 3 ||
      ![...expectedTypes].every((t) => foundTypes.has(t))
    ) {
      throw new InternalServerErrorException(
        'Inconsistencia en la configuración de Sobre Nosotros: se esperan exactamente los 3 bloques predefinidos',
      );
    }
  }

  /**
   * Mapea de forma segura la entidad ContentAboutUsPage al DTO de respuesta pública/admin.
   * Sanitiza los assets multimedia vinculados a cada bloque exponiendo únicamente
   * id, publicUrl, widthPx, heightPx, alt / originalName, ocultando estrictamente
   * storageKey y hashes internos.
   */
  mapToDto(page: ContentAboutUsPage): AboutUsPageResponseDto {
    return AboutUsPageResponseDto.fromEntity(page);
  }

  /**
   * Persiste la página y sus bloques dentro o fuera de una transacción.
   */
  async save(
    page: ContentAboutUsPage,
    queryRunner?: QueryRunner,
  ): Promise<ContentAboutUsPage> {
    const manager = queryRunner
      ? queryRunner.manager
      : this.pageRepository.manager;
    return manager.save(ContentAboutUsPage, page);
  }

  /**
   * Ejecutor de transacciones gestionado.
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
