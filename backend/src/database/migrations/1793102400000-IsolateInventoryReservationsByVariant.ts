import { MigrationInterface, QueryRunner } from 'typeorm';

export class IsolateInventoryReservationsByVariant1793102400000
  implements MigrationInterface
{
  name = 'IsolateInventoryReservationsByVariant1793102400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Ampliar ENUM con estados terminales EXPIRED y CANCELLED si no existen
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_enum
          WHERE enumlabel = 'EXPIRED'
            AND enumtypid = 'inventory_reservations_status_enum'::regtype
        ) THEN
          ALTER TYPE "inventory_reservations_status_enum" ADD VALUE 'EXPIRED';
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_enum
          WHERE enumlabel = 'CANCELLED'
            AND enumtypid = 'inventory_reservations_status_enum'::regtype
        ) THEN
          ALTER TYPE "inventory_reservations_status_enum" ADD VALUE 'CANCELLED';
        END IF;
      END $$;
    `);

    // 2. Agregar columnas para aislamiento unívoco por variante y sucursal
    await queryRunner.query(`
      ALTER TABLE "inventory_reservations"
      ADD COLUMN IF NOT EXISTS "variant_id" uuid,
      ADD COLUMN IF NOT EXISTS "inventory_detail_id" uuid,
      ADD COLUMN IF NOT EXISTS "branch_id" uuid,
      ADD COLUMN IF NOT EXISTS "sku" character varying(100)
    `);

    // 3. Crear foreign keys con política de borrado seguro
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'FK_inv_res_variant'
            AND table_name = 'inventory_reservations'
        ) THEN
          ALTER TABLE "inventory_reservations"
          ADD CONSTRAINT "FK_inv_res_variant"
          FOREIGN KEY ("variant_id") REFERENCES "product_variant_configs"("id") ON DELETE SET NULL;
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'FK_inv_res_inventory_detail'
            AND table_name = 'inventory_reservations'
        ) THEN
          ALTER TABLE "inventory_reservations"
          ADD CONSTRAINT "FK_inv_res_inventory_detail"
          FOREIGN KEY ("inventory_detail_id") REFERENCES "inventory_details"("id") ON DELETE SET NULL;
        END IF;
      END $$;
    `);

    // 4. Crear índices compuestos para optimizar consultas de reservas vivas
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inv_res_detail_status_expires"
      ON "inventory_reservations" ("inventory_detail_id", "status", "expires_at");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inv_res_variant_status_expires"
      ON "inventory_reservations" ("variant_id", "status", "expires_at");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inv_res_branch_status_expires"
      ON "inventory_reservations" ("branch_id", "status", "expires_at");
    `);

    // 5. Regularización histórica de reservas huérfanas con producto de variante única
    await queryRunner.query(`
      UPDATE "inventory_reservations" ir
      SET "inventory_detail_id" = sub.detail_id,
          "variant_id" = sub.variant_id
      FROM (
        SELECT pvc.product_id, pvc.id AS variant_id, pvc.inventory_detail_id AS detail_id
        FROM product_variant_configs pvc
        WHERE pvc.product_id IN (
          SELECT product_id FROM product_variant_configs GROUP BY product_id HAVING COUNT(*) = 1
        )
      ) sub
      WHERE ir.product_id = sub.product_id
        AND ir.inventory_detail_id IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 1. Eliminar índices
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_inv_res_branch_status_expires"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_inv_res_variant_status_expires"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_inv_res_detail_status_expires"`,
    );

    // 2. Eliminar foreign keys
    await queryRunner.query(
      `ALTER TABLE "inventory_reservations" DROP CONSTRAINT IF EXISTS "FK_inv_res_inventory_detail"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_reservations" DROP CONSTRAINT IF EXISTS "FK_inv_res_variant"`,
    );

    // 3. Eliminar columnas añadidas
    await queryRunner.query(`
      ALTER TABLE "inventory_reservations"
      DROP COLUMN IF EXISTS "sku",
      DROP COLUMN IF EXISTS "branch_id",
      DROP COLUMN IF EXISTS "inventory_detail_id",
      DROP COLUMN IF EXISTS "variant_id"
    `);
  }
}
