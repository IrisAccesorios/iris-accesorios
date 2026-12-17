import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La tabla de inventarios se creó cuando products.id todavía era integer.
 * Products usa UUID actualmente, por lo que el eager join de Inventory fallaba
 * con `operator does not exist: uuid = integer` al publicar un producto.
 */
export class FixInventoryProductReferenceType1790874000008 implements MigrationInterface {
  name = 'FixInventoryProductReferenceType1790874000008';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "inventories"
      DROP CONSTRAINT IF EXISTS "FK_92fc0c77bab4a656b9619322c62"
    `);
    await queryRunner.query(`
      ALTER TABLE "inventories"
      DROP CONSTRAINT IF EXISTS "REL_92fc0c77bab4a656b9619322c6"
    `);
    await queryRunner.query(`
      ALTER TABLE "inventories"
      ALTER COLUMN "product_id" TYPE uuid
      USING NULLIF("product_id"::text, '')::uuid
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = 'public.inventories'::regclass
            AND conname = 'UQ_inventories_product_id'
        ) THEN
          ALTER TABLE "inventories"
          ADD CONSTRAINT "UQ_inventories_product_id" UNIQUE ("product_id");
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = 'public.inventories'::regclass
            AND conname = 'FK_inventories_product_id'
        ) THEN
          ALTER TABLE "inventories"
          ADD CONSTRAINT "FK_inventories_product_id"
          FOREIGN KEY ("product_id") REFERENCES "products"("id")
          ON DELETE SET NULL;
        END IF;
      END $$;
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    throw new Error(
      'Rollback bloqueado: product_id es UUID en el esquema inicial. ' +
        'Convertirlo a integer usando NULL borraría las referencias existentes.',
    );
  }
}
