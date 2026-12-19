import { MigrationInterface, QueryRunner } from 'typeorm';

export class HeroBannerMobileImages1795200000002 implements MigrationInterface {
  name = 'HeroBannerMobileImages1795200000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "content_hero_banner" ADD COLUMN IF NOT EXISTS "mobile_image_asset_id" uuid`,
    );
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = 'public.content_hero_banner'::regclass
            AND conname = 'FK_hero_banner_mobile_image'
        ) THEN
          ALTER TABLE "content_hero_banner"
          ADD CONSTRAINT "FK_hero_banner_mobile_image"
          FOREIGN KEY ("mobile_image_asset_id")
          REFERENCES "content_media_asset"("id") ON DELETE RESTRICT;
        END IF;
      END $$;
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_hero_banner_mobile_image_asset_id"
      ON "content_hero_banner" ("mobile_image_asset_id")`);
    // Los banners existentes conservan image_asset_id como escritorio;
    // NULL en mobile_image_asset_id activa el fallback en el DTO público.
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX IF EXISTS "idx_hero_banner_mobile_image_asset_id"',
    );
    await queryRunner.query(
      'ALTER TABLE "content_hero_banner" DROP CONSTRAINT IF EXISTS "FK_hero_banner_mobile_image"',
    );
    await queryRunner.query(
      'ALTER TABLE "content_hero_banner" DROP COLUMN IF EXISTS "mobile_image_asset_id"',
    );
  }
}
