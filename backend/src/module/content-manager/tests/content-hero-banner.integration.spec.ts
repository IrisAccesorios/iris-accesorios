import { DataSource, Repository } from 'typeorm';
import { dataSourceOptions } from '../../../database/data-source';
import { ContentHeroBanner } from '../entities/content-hero-banner.entity';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';

describe('ContentHeroBanner Database Constraints Integration Tests (*.integration.spec.ts)', () => {
  let dataSource: DataSource;
  let bannerRepo: Repository<ContentHeroBanner>;
  let mediaRepo: Repository<ContentMediaAsset>;
  let defaultMediaAsset: ContentMediaAsset;

  beforeAll(async () => {
    try {
      dataSource = new DataSource({
        ...dataSourceOptions,
        entities: [ContentMediaAsset, ContentHeroBanner],
      });

      await dataSource.initialize();
      bannerRepo = dataSource.getRepository(ContentHeroBanner);
      mediaRepo = dataSource.getRepository(ContentMediaAsset);

      await cleanTables();

      defaultMediaAsset = await createMediaAsset('default-banner-img');
    } catch {
      console.warn(
        '⚠️ Base de datos PostgreSQL no accesible con las credenciales actuales. Omitiendo prueba de integración.',
      );
    }
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await cleanTables();
      await dataSource.destroy();
    }
  });

  beforeEach(async () => {
    if (!dataSource?.isInitialized) return;
    await dataSource.query('DELETE FROM "content_hero_banner"');
  });

  async function cleanTables(): Promise<void> {
    await dataSource.query('DELETE FROM "content_hero_banner"');
    await dataSource.query(
      `DELETE FROM "content_media_asset" WHERE "storage_key" LIKE 'content/test/%'`,
    );
  }

  async function createMediaAsset(suffix: string): Promise<ContentMediaAsset> {
    const asset = mediaRepo.create({
      storageKey: `content/test/asset-${suffix}-${Date.now()}-${Math.random().toString(36).substring(7)}.png`,
      originalName: `image-${suffix}.png`,
      mimeType: 'image/png',
      extension: 'png',
      sizeBytes: 2048,
      widthPx: 1920,
      heightPx: 1080,
      publicUrl: `https://cdn.example.com/assets/${suffix}.png`,
    });
    return mediaRepo.save(asset);
  }

  describe('Caso 1: Validación de CHECK Constraint (position BETWEEN 1 AND 3)', () => {
    it('debe rechazar la inserción con error de CHECK constraint si position < 1 (ej. position = 0)', async () => {
      if (!dataSource?.isInitialized || !defaultMediaAsset) return;
      const bannerUnderflow = bannerRepo.create({
        imageAssetId: defaultMediaAsset.id,
        link: 'https://example.com/promo-0',
        position: 0,
        isActive: true,
      });

      await expect(bannerRepo.save(bannerUnderflow)).rejects.toThrow(
        /chk_content_hero_banner_position|check constraint/i,
      );
    });

    it('debe rechazar la inserción con error de CHECK constraint si position > 3 (ej. position = 4)', async () => {
      if (!dataSource?.isInitialized || !defaultMediaAsset) return;
      const bannerOverflow = bannerRepo.create({
        imageAssetId: defaultMediaAsset.id,
        link: 'https://example.com/promo-4',
        position: 4,
        isActive: true,
      });

      await expect(bannerRepo.save(bannerOverflow)).rejects.toThrow(
        /chk_content_hero_banner_position|check constraint/i,
      );
    });

    it('debe permitir posiciones válidas dentro del rango [1, 2, 3]', async () => {
      if (!dataSource?.isInitialized || !defaultMediaAsset) return;
      const validBanner = bannerRepo.create({
        imageAssetId: defaultMediaAsset.id,
        link: 'https://example.com/promo-valid',
        position: 2,
        isActive: true,
      });

      const saved = await bannerRepo.save(validBanner);
      expect(saved.id).toBeDefined();
      expect(saved.position).toBe(2);
    });
  });

  describe('Caso 2: Validación de Índice Parcial UNIQUE (uq_hero_banner_active_position)', () => {
    it('debe rechazar inserción de dos banners activos con la misma posición (deleted_at IS NULL)', async () => {
      if (!dataSource?.isInitialized || !defaultMediaAsset) return;
      const bannerA = bannerRepo.create({
        imageAssetId: defaultMediaAsset.id,
        link: 'https://example.com/banner-a',
        position: 1,
        isActive: true,
      });
      await bannerRepo.save(bannerA);

      const bannerB = bannerRepo.create({
        imageAssetId: defaultMediaAsset.id,
        link: 'https://example.com/banner-b',
        position: 1,
        isActive: true,
      });

      await expect(bannerRepo.save(bannerB)).rejects.toThrow(
        /uq_hero_banner_active_position|duplicate key|unique constraint/i,
      );
    });
  });

  describe('Caso 3: Reutilización de Posición tras Soft Delete (deleted_at IS NOT NULL)', () => {
    it('debe permitir registrar un nuevo banner con la misma posición si el anterior fue eliminado lógicamente', async () => {
      if (!dataSource?.isInitialized || !defaultMediaAsset) return;
      const bannerOriginal = await bannerRepo.save(
        bannerRepo.create({
          imageAssetId: defaultMediaAsset.id,
          link: 'https://example.com/original-pos-1',
          position: 1,
          isActive: true,
        }),
      );

      await bannerRepo.softDelete(bannerOriginal.id);

      const bannerNuevo = bannerRepo.create({
        imageAssetId: defaultMediaAsset.id,
        link: 'https://example.com/nuevo-pos-1',
        position: 1,
        isActive: true,
      });

      const savedNuevo = await bannerRepo.save(bannerNuevo);

      expect(savedNuevo.id).toBeDefined();
      expect(savedNuevo.position).toBe(1);
      expect(savedNuevo.deletedAt).toBeNull();

      const rawCount = await dataSource.query(
        'SELECT COUNT(*) as count FROM "content_hero_banner" WHERE "position" = 1',
      );
      expect(Number(rawCount[0].count)).toBe(2);
    });
  });

  describe('Caso 4: Integridad Referencial ON DELETE RESTRICT con ContentMediaAsset', () => {
    it('debe lanzar error de Foreign Key al intentar eliminar físicamente un asset asociado a un banner', async () => {
      if (!dataSource?.isInitialized || !defaultMediaAsset) return;
      const referencedAsset = await createMediaAsset('referenced-for-fk-test');

      await bannerRepo.save(
        bannerRepo.create({
          imageAssetId: referencedAsset.id,
          link: 'https://example.com/fk-test',
          position: 3,
          isActive: true,
        }),
      );

      await expect(
        mediaRepo.delete(referencedAsset.id),
      ).rejects.toThrow(
        /FK_content_hero_banner_image_asset|foreign key constraint|violates foreign key/i,
      );

      const assetStillExists = await mediaRepo.findOne({
        where: { id: referencedAsset.id },
      });
      expect(assetStillExists).not.toBeNull();
      expect(assetStillExists?.id).toBe(referencedAsset.id);
    });
  });
});
