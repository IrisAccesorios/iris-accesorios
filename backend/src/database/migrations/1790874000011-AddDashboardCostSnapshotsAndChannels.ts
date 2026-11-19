import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migración estrictamente aditiva para dar soporte al Dashboard analítico:
 * 1. Snapshots de Costos Históricos e Identificación de Tipo de Línea en order_items.
 * 2. Canal de Venta Atribuible en orders.
 * 3. Atribución de Inventario a Sucursales Físicas en inventory_details.
 *
 * REGLAS DE ORO DE BASE DE DATOS Y GOBERNANZA:
 * a) Prohibido synchronize: true.
 * b) Prohibido retrocompletar costos históricos con precios de catálogo actuales (unit_cost_snapshot queda NULL
 *    en registros preexistentes para forzar la auditoría contable y bandera HISTORICAL_COST_UNAVAILABLE).
 * c) Prohibido asignar canales a datos antiguos sin evidencia comprobable (channel queda NULL en registros antiguos).
 * d) Reversibilidad total garantizada en down() sin pérdida de datos no aditivos.
 */
export class AddDashboardCostSnapshotsAndChannels1790874000011 implements MigrationInterface {
  name = 'AddDashboardCostSnapshotsAndChannels1790874000011';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Columnas aditivas en order_items
    await queryRunner.query(`
      ALTER TABLE "order_items"
      ADD COLUMN IF NOT EXISTS "unit_cost_snapshot" numeric(12,2) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS "kind" character varying(20) NOT NULL DEFAULT 'PRODUCT';
    `);

    // Restricciones de integridad para order_items
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "order_items"
        ADD CONSTRAINT "chk_order_items_unit_cost_snapshot_non_negative"
        CHECK ("unit_cost_snapshot" IS NULL OR "unit_cost_snapshot" >= 0);
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "order_items"
        ADD CONSTRAINT "chk_order_items_kind"
        CHECK ("kind" IN ('PRODUCT', 'SERVICE'));
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);

    // 2. Columna aditiva en orders (canal de venta atribuible)
    await queryRunner.query(`
      ALTER TABLE "orders"
      ADD COLUMN IF NOT EXISTS "channel" character varying(50) DEFAULT NULL;
    `);

    // 3. Columna aditiva en inventory_details (aislamiento por sucursal física)
    await queryRunner.query(`
      ALTER TABLE "inventory_details"
      ADD COLUMN IF NOT EXISTS "branch_id" uuid DEFAULT NULL;
    `);

    // Relación de clave foránea con branches (aislamiento multialmacén seguro)
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "inventory_details"
        ADD CONSTRAINT "FK_inventory_details_branch"
        FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL;
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 1. Revertir inventory_details
    await queryRunner.query(`
      ALTER TABLE "inventory_details"
      DROP CONSTRAINT IF EXISTS "FK_inventory_details_branch";
    `);

    await queryRunner.query(`
      ALTER TABLE "inventory_details"
      DROP COLUMN IF EXISTS "branch_id";
    `);

    // 2. Revertir orders
    await queryRunner.query(`
      ALTER TABLE "orders"
      DROP COLUMN IF EXISTS "channel";
    `);

    // 3. Revertir order_items
    await queryRunner.query(`
      ALTER TABLE "order_items"
      DROP CONSTRAINT IF EXISTS "chk_order_items_kind",
      DROP CONSTRAINT IF EXISTS "chk_order_items_unit_cost_snapshot_non_negative",
      DROP COLUMN IF EXISTS "kind",
      DROP COLUMN IF EXISTS "unit_cost_snapshot";
    `);
  }
}
