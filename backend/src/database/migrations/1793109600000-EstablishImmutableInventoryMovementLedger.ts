import { MigrationInterface, QueryRunner } from 'typeorm';

export class EstablishImmutableInventoryMovementLedger1793109600000
  implements MigrationInterface
{
  name = 'EstablishImmutableInventoryMovementLedger1793109600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Agregar columnas de auditoría y trazabilidad si no existen
    await queryRunner.query(`
      ALTER TABLE "inventory_movements"
      ADD COLUMN IF NOT EXISTS "reference_type" varchar(50),
      ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(128),
      ADD COLUMN IF NOT EXISTS "branch_id" uuid,
      ADD COLUMN IF NOT EXISTS "product_variant_id" uuid;
    `);

    // 2. Backfill de product_variant_id a partir de inventory_detail_id si está presente
    await queryRunner.query(`
      UPDATE "inventory_movements" AS im
      SET "product_variant_id" = pvc.id
      FROM "product_variant_configs" AS pvc
      WHERE im."inventory_detail_id" = pvc."inventory_detail_id"
        AND im."product_variant_id" IS NULL
        AND (
          SELECT COUNT(*) FROM "product_variant_configs" AS candidates
          WHERE candidates."inventory_detail_id" = im."inventory_detail_id"
        ) = 1;
    `);

    // 3. Crear índice único para idempotency_key
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_inventory_movements_idempotency_key"
      ON "inventory_movements" ("idempotency_key")
      WHERE "idempotency_key" IS NOT NULL;
    `);

    // 4. Crear constraint de unicidad compuesto para evitar movimientos duplicados para el mismo hecho de negocio
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_inv_mov_business_event"
      ON "inventory_movements" ("reference_type", "reference_id", "product_variant_id", "type")
      WHERE "reference_type" IS NOT NULL AND "reference_id" IS NOT NULL AND "product_variant_id" IS NOT NULL;
    `);

    // 5. Crear índices de búsqueda y ordenación
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_inv_mov_ref_event"
      ON "inventory_movements" ("reference_type", "reference_id", "product_variant_id", "type");

      CREATE INDEX IF NOT EXISTS "idx_inventory_movements_branch_id"
      ON "inventory_movements" ("branch_id");

      CREATE INDEX IF NOT EXISTS "idx_inventory_movements_created_at"
      ON "inventory_movements" ("created_at" DESC);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Reversión de índices y constraints
    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_inventory_movements_created_at";
      DROP INDEX IF EXISTS "idx_inventory_movements_branch_id";
      DROP INDEX IF EXISTS "idx_inv_mov_ref_event";
      DROP INDEX IF EXISTS "uq_inv_mov_business_event";
      DROP INDEX IF EXISTS "uq_inventory_movements_idempotency_key";
    `);

    // Reversión de columnas
    await queryRunner.query(`
      ALTER TABLE "inventory_movements"
      DROP COLUMN IF EXISTS "product_variant_id",
      DROP COLUMN IF EXISTS "branch_id",
      DROP COLUMN IF EXISTS "idempotency_key",
      DROP COLUMN IF EXISTS "reference_type";
    `);
  }
}
