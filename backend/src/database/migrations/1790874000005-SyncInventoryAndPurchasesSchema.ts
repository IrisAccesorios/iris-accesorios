import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sincroniza las tablas de inventario y compras con las entidades actuales.
 *
 * Las migraciones originales crean la primera versión de estas tablas, pero
 * varios campos incorporados posteriormente solo existían en las entidades.
 * Eso provocaba respuestas 500 incluso para usuarios con todos los permisos.
 */
export class SyncInventoryAndPurchasesSchema1790874000005 implements MigrationInterface {
  name = 'SyncInventoryAndPurchasesSchema1790874000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "inventories"
      ADD COLUMN IF NOT EXISTS "created_by" uuid
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'product_gender_enum') THEN
          CREATE TYPE "product_gender_enum" AS ENUM ('FEMALE', 'MALE', 'UNISEX');
        END IF;
      END
      $$
    `);

    await queryRunner.query(`
      ALTER TABLE "supplier_purchases"
      ADD COLUMN IF NOT EXISTS "reference" varchar(20),
      ADD COLUMN IF NOT EXISTS "purchase_date" date,
      ADD COLUMN IF NOT EXISTS "brand" varchar(100),
      ADD COLUMN IF NOT EXISTS "category_id" integer,
      ADD COLUMN IF NOT EXISTS "gender" "product_gender_enum",
      ADD COLUMN IF NOT EXISTS "product_name" varchar(200),
      ADD COLUMN IF NOT EXISTS "total_amount" numeric(12,2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "total_quantity" integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "invoice_url" varchar(500),
      ADD COLUMN IF NOT EXISTS "inventory_id" uuid,
      ADD COLUMN IF NOT EXISTS "created_by" uuid,
      ADD COLUMN IF NOT EXISTS "deleted_at" timestamptz
    `);

    // Las filas históricas no tenían nombre; se completan antes del NOT NULL.
    await queryRunner.query(`
      UPDATE "supplier_purchases"
      SET "product_name" = 'Producto histórico'
      WHERE "product_name" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "supplier_purchases"
      ALTER COLUMN "product_name" SET NOT NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_supplier_purchases_reference"
      ON "supplier_purchases" ("reference")
      WHERE "reference" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_supplier_purchases_category_id"
      ON "supplier_purchases" ("category_id")
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'FK_supplier_purchases_created_by'
        ) THEN
          ALTER TABLE "supplier_purchases"
          ADD CONSTRAINT "FK_supplier_purchases_created_by"
          FOREIGN KEY ("created_by") REFERENCES "users"("id")
          ON DELETE SET NULL;
        END IF;
      END
      $$
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // InitialSchema ya crea created_by, reference, gender y las demás columnas.
    // Reversión de sólo las estructuras añadidas por esta migración.
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP CONSTRAINT IF EXISTS "FK_supplier_purchases_created_by"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_supplier_purchases_category_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_supplier_purchases_reference"`,
    );
  }
}
