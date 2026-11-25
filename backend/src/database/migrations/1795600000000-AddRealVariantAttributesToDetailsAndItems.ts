import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRealVariantAttributesToDetailsAndItems1795600000000
  implements MigrationInterface
{
  name = 'AddRealVariantAttributesToDetailsAndItems1795600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "inventory_details"
      ADD COLUMN IF NOT EXISTS "material" character varying(100),
      ADD COLUMN IF NOT EXISTS "color_base" character varying(50),
      ADD COLUMN IF NOT EXISTS "color_detail" character varying(50);
    `);

    await queryRunner.query(`
      ALTER TABLE "inventory_details"
      ALTER COLUMN "size" DROP NOT NULL,
      ALTER COLUMN "color" DROP NOT NULL;
    `);

    await queryRunner.query(`
      ALTER TABLE "inventory_details"
      DROP CONSTRAINT IF EXISTS "color_hex_format";
    `);

    await queryRunner.query(`
      ALTER TABLE "inventory_details"
      ADD CONSTRAINT "color_hex_format"
      CHECK (color IS NULL OR color ~ '^#[0-9a-fA-F]{6}$');
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inventory_details_variant_attrs"
      ON "inventory_details" ("inventory_id", "material", "color_base", "color_detail");
    `);

    await queryRunner.query(`
      ALTER TABLE "supplier_purchase_items"
      ADD COLUMN IF NOT EXISTS "material" character varying(100),
      ADD COLUMN IF NOT EXISTS "color_base" character varying(50),
      ADD COLUMN IF NOT EXISTS "color_detail" character varying(50);
    `);

    await queryRunner.query(`
      ALTER TABLE "supplier_purchase_items"
      ALTER COLUMN "size" DROP NOT NULL,
      ALTER COLUMN "color" DROP NOT NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_inventory_details_variant_attrs";
    `);

    await queryRunner.query(`
      ALTER TABLE "supplier_purchase_items"
      DROP COLUMN IF EXISTS "color_detail",
      DROP COLUMN IF EXISTS "color_base",
      DROP COLUMN IF EXISTS "material";
    `);

    await queryRunner.query(`
      UPDATE "supplier_purchase_items" SET "size" = '' WHERE "size" IS NULL;
    `);
    await queryRunner.query(`
      UPDATE "supplier_purchase_items" SET "color" = '#000000' WHERE "color" IS NULL;
    `);
    await queryRunner.query(`
      ALTER TABLE "supplier_purchase_items"
      ALTER COLUMN "size" SET NOT NULL,
      ALTER COLUMN "color" SET NOT NULL;
    `);

    await queryRunner.query(`
      ALTER TABLE "inventory_details"
      DROP COLUMN IF EXISTS "color_detail",
      DROP COLUMN IF EXISTS "color_base",
      DROP COLUMN IF EXISTS "material";
    `);

    await queryRunner.query(`
      UPDATE "inventory_details" SET "size" = '' WHERE "size" IS NULL;
    `);
    await queryRunner.query(`
      UPDATE "inventory_details" SET "color" = '#000000' WHERE "color" IS NULL;
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_details"
      DROP CONSTRAINT IF EXISTS "color_hex_format";
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_details"
      ALTER COLUMN "size" SET NOT NULL,
      ALTER COLUMN "color" SET NOT NULL;
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_details"
      ADD CONSTRAINT "color_hex_format"
      CHECK (color ~ '^#[0-9a-fA-F]{6}$');
    `);
  }
}
