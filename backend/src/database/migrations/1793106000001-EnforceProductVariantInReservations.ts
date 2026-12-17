import { MigrationInterface, QueryRunner } from 'typeorm';

export class EnforceProductVariantInReservations1793106000001 implements MigrationInterface {
  name = 'EnforceProductVariantInReservations1793106000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // El estado AMBIGUOUS_HISTORICAL se agrega y confirma en la migración
    // inmediatamente anterior. Esta migración ejecuta solo el backfill atómico.

    // 1. Agregar columnas product_variant_id, is_ambiguous y audit_notes
    await queryRunner.query(`
      ALTER TABLE "inventory_reservations"
      ADD COLUMN IF NOT EXISTS "product_variant_id" uuid,
      ADD COLUMN IF NOT EXISTS "is_ambiguous" boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS "audit_notes" text
    `);

    // 3. Sincronizar product_variant_id con variant_id si ya existían datos
    await queryRunner.query(`
      UPDATE "inventory_reservations"
      SET "product_variant_id" = "variant_id"
      WHERE "product_variant_id" IS NULL
        AND "variant_id" IS NOT NULL
    `);

    // 4. Backfill Caso A: Productos con exactamente 1 variante registrada
    await queryRunner.query(`
      UPDATE "inventory_reservations" ir
      SET "product_variant_id" = single_pvc.id,
          "inventory_detail_id" = COALESCE(ir.inventory_detail_id, single_pvc.inventory_detail_id),
          "variant_id" = COALESCE(ir.variant_id, single_pvc.id)
      FROM (
        SELECT pvc.product_id, pvc.id, pvc.inventory_detail_id
        FROM product_variant_configs pvc
        WHERE pvc.product_id IN (
          SELECT product_id FROM product_variant_configs GROUP BY product_id HAVING COUNT(*) = 1
        )
      ) single_pvc
      WHERE ir.product_id = single_pvc.product_id
        AND ir.product_variant_id IS NULL
    `);

    // 5. Backfill Caso B: Coincidencia por SKU en order_items históricos
    await queryRunner.query(`
      UPDATE "inventory_reservations" ir
      SET "product_variant_id" = pvc.id,
          "inventory_detail_id" = COALESCE(ir.inventory_detail_id, id_detail.id),
          "variant_id" = COALESCE(ir.variant_id, pvc.id),
          "sku" = COALESCE(ir.sku, oi.sku)
      FROM order_items oi
      INNER JOIN inventory_details id_detail ON id_detail.sku = oi.sku
      INNER JOIN product_variant_configs pvc ON pvc.inventory_detail_id = id_detail.id
      WHERE ir.order_id = oi."orderId"
        AND ir.product_id = oi."productId"
        AND ir.product_variant_id IS NULL
    `);

    // 6. Aislar y marcar reservas ambiguas no conciliables automáticamente (BE-FIX-INV-02)
    await queryRunner.query(`
      UPDATE "inventory_reservations" ir
      SET "is_ambiguous" = true,
          "status" = 'AMBIGUOUS_HISTORICAL',
          "audit_notes" = 'BE-FIX-INV-02: Reserva histórica ambigua en producto multivariante aislada para conciliación manual sin imputación arbitraria'
      WHERE ir.product_variant_id IS NULL
        AND EXISTS (
          SELECT 1 FROM product_variant_configs pvc WHERE pvc.product_id = ir.product_id
        )
    `);

    // 7. Crear Foreign Key con política estricta ON DELETE RESTRICT
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'FK_inv_res_product_variant_restrict'
            AND table_name = 'inventory_reservations'
        ) THEN
          ALTER TABLE "inventory_reservations"
          ADD CONSTRAINT "FK_inv_res_product_variant_restrict"
          FOREIGN KEY ("product_variant_id") REFERENCES "product_variant_configs"("id") ON DELETE RESTRICT;
        END IF;
      END $$;
    `);

    // 8. Crear índices compuestos requeridos para consultas optimizadas
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inv_res_branch_variant_status"
      ON "inventory_reservations" ("branch_id", "product_variant_id", "status");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inv_res_variant_status"
      ON "inventory_reservations" ("product_variant_id", "status");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 1. Eliminar índices
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_inv_res_variant_status"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_inv_res_branch_variant_status"`,
    );

    // 2. Eliminar Foreign Key restrictiva
    await queryRunner.query(
      `ALTER TABLE "inventory_reservations" DROP CONSTRAINT IF EXISTS "FK_inv_res_product_variant_restrict"`,
    );

    // No alterar silenciosamente datos históricos ni convertirlos a RELEASED.
    const ambiguous = await queryRunner.query(`
      SELECT COUNT(*)::int AS count
      FROM "inventory_reservations"
      WHERE "status" = 'AMBIGUOUS_HISTORICAL'
    `);
    if (Number(ambiguous?.[0]?.count ?? 0) > 0) {
      throw new Error(
        'Rollback detenido: existen reservas AMBIGUOUS_HISTORICAL. ' +
          'Se requiere conciliación y respaldo antes de revertir.',
      );
    }

    // 4. Eliminar columnas añadidas
    await queryRunner.query(`
      ALTER TABLE "inventory_reservations"
      DROP COLUMN IF EXISTS "audit_notes",
      DROP COLUMN IF EXISTS "is_ambiguous",
      DROP COLUMN IF EXISTS "product_variant_id"
    `);
  }
}
