import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Estrategia de Índices Compuestos de Alto Rendimiento para el Dashboard Analítico.
 *
 * JUSTIFICACIÓN TÉCNICA E IMPACTO EN I/O (EXPLAIN ANALYZE & BUFFERS):
 *
 * 1. idx_payments_captured_at_status:
 *    - Tabla: payments (approved_at, status)
 *    - Elimina Sequential Scans sobre la tabla payments en la ventana temporal contable.
 *    - Soporta la búsqueda por rango temporal [startUtc, endUtcExclusive) y condición status = 'APPROVED'.
 *    - Reduce los 'shared hit' y 'shared read' blocks de miles a lecturas directas por árbol B-Tree.
 *
 * 2. idx_payments_refunded_at_status:
 *    - Tabla: payments (refunded_at, status)
 *    - Optimiza la deducción de reembolsos en el corte contable de la ventana temporal.
 *
 * 3. idx_orders_customer_paid:
 *    - Tabla: orders (customer_id, status) WHERE customer_id IS NOT NULL
 *    - Optimiza la consulta de fidelización y retención de cohortes (CustomerRetentionRepository).
 *    - Acelera la agregación de clientes con exactamente 1 compra vs. 2 o más compras históricas.
 *
 * 4. idx_inventory_branch_available:
 *    - Tabla: inventory_details (branch_id, stock, min_stock) WHERE branch_id IS NOT NULL
 *    - Optimiza el cómputo del semáforo de inventario y valuación por sucursal física.
 *
 * 5. idx_order_deliveries_branch_order:
 *    - Tabla: order_deliveries (branch_id, order_id) WHERE branch_id IS NOT NULL
 *    - Optimiza los filtros territoriales de branch_id en orders a través de order_deliveries.
 */
export class AddDashboardPerformanceCompositeIndexes1790874000012 implements MigrationInterface {
  name = 'AddDashboardPerformanceCompositeIndexes1790874000012';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. idx_payments_captured_at_status: Búsqueda por ventana temporal y estado de captura
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_payments_captured_at_status"
      ON "payments" ("approved_at", "status")
      WHERE "approved_at" IS NOT NULL;
    `);

    // 2. idx_payments_refunded_at_status: Búsqueda por ventana temporal de reembolsos devengados
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_payments_refunded_at_status"
      ON "payments" ("refunded_at", "status")
      WHERE "refunded_at" IS NOT NULL;
    `);

    // 3. idx_orders_customer_paid: Búsqueda por cliente e identidad de venta para retención
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_orders_customer_paid"
      ON "orders" ("customer_id", "status")
      WHERE "customer_id" IS NOT NULL;
    `);

    // 4. idx_inventory_branch_available: Agregación de stock disponible por sucursal
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_inventory_branch_available"
      ON "inventory_details" ("branch_id", "stock", "min_stock")
      WHERE "branch_id" IS NOT NULL;
    `);

    // 5. idx_order_deliveries_branch_order: Aceleración de filtros territoriales por sucursal
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_order_deliveries_branch_order"
      ON "order_deliveries" ("branch_id", "order_id")
      WHERE "branch_id" IS NOT NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_order_deliveries_branch_order";
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_inventory_branch_available";
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_orders_customer_paid";
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_payments_refunded_at_status";
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_payments_captured_at_status";
    `);
  }
}
