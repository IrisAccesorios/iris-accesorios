import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ============================================================================
 * Migración Canónica: Optimización de Índices, Cobertura de FKs y Depuración
 * Código: MIG-DBA-PERF-OPT-001
 * ============================================================================
 * Objetivos:
 *  1. Eliminar 7 grupos de índices redundantemente duplicados generados por TypeORM/DDL.
 *  2. Crear 12 índices de alta eficiencia B-Tree y parciales para cubrir FKs huérfanas
 *     y patrones de ordenamiento/filtrado frecuentes (eliminando Sequential Scans).
 *  3. Ejecutar ANALYZE sobre las tablas impactadas para actualizar las estadísticas
 *     del optimizador de PostgreSQL.
 * ============================================================================
 */
export class OptimizeIndexesAndForeignKeys1790960000000 implements MigrationInterface {
  name = 'OptimizeIndexesAndForeignKeys1790960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ------------------------------------------------------------------------
    // 1. DEPURACIÓN DE ÍNDICES Y CONSTRAINTS DUPLICADOS / REDUNDANTES
    // ------------------------------------------------------------------------

    // A. payments: Conservar UQ_payments_order_id
    await queryRunner.query(
      `ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS "UQ_b2f7b823a21562eeca20e72b006";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."IDX_b2f7b823a21562eeca20e72b00";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."UQ_b2f7b823a21562eeca20e72b006";`,
    );

    // B. orders: Conservar IDX_orders_order_number
    await queryRunner.query(
      `ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS "UQ_59b0c3b34ea0fa5562342f24143";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."UQ_59b0c3b34ea0fa5562342f24143";`,
    );

    // C. order_deliveries: Conservar UQ_order_deliveries_order_id
    await queryRunner.query(
      `ALTER TABLE public.order_deliveries DROP CONSTRAINT IF EXISTS "UQ_cdaeaafd545a83793ca571d3c89";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."UQ_cdaeaafd545a83793ca571d3c89";`,
    );

    // D. departments: Conservar UQ_departments_code
    await queryRunner.query(
      `ALTER TABLE public.departments DROP CONSTRAINT IF EXISTS "UQ_91fddbe23e927e1e525c152baa3";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."UQ_91fddbe23e927e1e525c152baa3";`,
    );

    // E. branches: Conservar IDX_9c06cbb83feb2f0be6263bd47e (UNIQUE)
    await queryRunner.query(
      `ALTER TABLE public.branches DROP CONSTRAINT IF EXISTS "UQ_9c06cbb83feb2f0be6263bd47ee";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."UQ_9c06cbb83feb2f0be6263bd47ee";`,
    );

    // F. checkout_idempotencies: Conservar IDX_5af0e4adba5df53e35130e0632
    await queryRunner.query(
      `ALTER TABLE public.checkout_idempotencies DROP CONSTRAINT IF EXISTS "UQ_5af0e4adba5df53e35130e0632b";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."UQ_5af0e4adba5df53e35130e0632b";`,
    );

    // G. inventory_details: Conservar UQ_inventory_details_purchase_item_id
    await queryRunner.query(
      `ALTER TABLE public.inventory_details DROP CONSTRAINT IF EXISTS "REL_f11f9f675827128cf1d7418bc5";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."REL_f11f9f675827128cf1d7418bc5";`,
    );

    // ------------------------------------------------------------------------
    // 2. CREACIÓN DE ÍNDICES PARA COBERTURA DE FKs Y PATRONES DE CONSULTA
    // ------------------------------------------------------------------------

    // IDX-01: order_items (productId) - FK a products
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_order_items_product_id"
      ON public."order_items" ("productId");
    `);

    // IDX-02: orders (status, created_at DESC) - Filtro de administración y orden cronológico
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_orders_status_created_at"
      ON public."orders" ("status", "created_at" DESC);
    `);

    // IDX-03: orders (guest_customer_id) - FK parcial a guest_customers
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_orders_guest_customer_id"
      ON public."orders" ("guest_customer_id")
      WHERE "guest_customer_id" IS NOT NULL;
    `);

    // IDX-04: order_status_history (order_id, changed_at DESC) - Timeline de órdenes
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_order_status_history_order_changed"
      ON public."order_status_history" ("order_id", "changed_at" DESC);
    `);

    // IDX-05: inventory_movements (product_id, created_at DESC) - Kardex cronológico
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_inventory_movements_product_created"
      ON public."inventory_movements" ("product_id", "created_at" DESC);
    `);

    // IDX-06: inventory_movements (inventory_detail_id) - Trazabilidad por SKU variante
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_inventory_movements_inventory_detail"
      ON public."inventory_movements" ("inventory_detail_id");
    `);

    // IDX-07: supplier_purchases (supplier_id, purchase_date DESC) - Historial de compras
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_supplier_purchases_supplier_date"
      ON public."supplier_purchases" ("supplier_id", "purchase_date" DESC);
    `);

    // IDX-08: product_images (product_id, sort_order ASC) - Carga de galería ordenada
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_product_images_product_sort"
      ON public."product_images" ("product_id", "sort_order" ASC);
    `);

    // IDX-09: product_variant_configs (product_id) - Variantes por producto
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_product_variant_configs_product_id"
      ON public."product_variant_configs" ("product_id");
    `);

    // IDX-10: product_variant_configs (inventory_detail_id) - Cruce variante e inventario
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_product_variant_configs_inventory_detail"
      ON public."product_variant_configs" ("inventory_detail_id");
    `);

    // IDX-11: ecommerce_customer_addresses (customer_id, is_default) - Checkout dirección
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_ecommerce_customer_addresses_customer_default"
      ON public."ecommerce_customer_addresses" ("customer_id", "is_default");
    `);

    // IDX-12: products (created_at DESC) - Índice parcial para catálogo público activo
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_products_catalog_active"
      ON public."products" ("created_at" DESC)
      WHERE "deleted_at" IS NULL AND "is_published" = TRUE AND "status" = 'ACTIVE';
    `);

    // IDX-13: districts (department_id, name) - Unicidad compuesta para datos maestros geográficos
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_districts_department_id_name"
      ON public."districts" ("department_id", "name");
    `);

    // ------------------------------------------------------------------------
    // 3. ACTUALIZACIÓN DE ESTADÍSTICAS DEL OPTIMIZADOR
    // ------------------------------------------------------------------------
    await queryRunner.query(`ANALYZE public.order_items;`);
    await queryRunner.query(`ANALYZE public.orders;`);
    await queryRunner.query(`ANALYZE public.order_status_history;`);
    await queryRunner.query(`ANALYZE public.inventory_movements;`);
    await queryRunner.query(`ANALYZE public.supplier_purchases;`);
    await queryRunner.query(`ANALYZE public.product_images;`);
    await queryRunner.query(`ANALYZE public.product_variant_configs;`);
    await queryRunner.query(`ANALYZE public.ecommerce_customer_addresses;`);
    await queryRunner.query(`ANALYZE public.products;`);
    await queryRunner.query(`ANALYZE public.payments;`);
    await queryRunner.query(`ANALYZE public.districts;`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 1. Eliminar los nuevos índices creados
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."uq_districts_department_id_name";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_products_catalog_active";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_ecommerce_customer_addresses_customer_default";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_product_variant_configs_inventory_detail";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_product_variant_configs_product_id";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_product_images_product_sort";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_supplier_purchases_supplier_date";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_inventory_movements_inventory_detail";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_inventory_movements_product_created";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_order_status_history_order_changed";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_orders_guest_customer_id";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_orders_status_created_at";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS public."idx_order_items_product_id";`,
    );

    // 2. Restaurar índices redundantes previamente eliminados si se revierte
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_b2f7b823a21562eeca20e72b006" 
      ON public.payments (order_id);
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_59b0c3b34ea0fa5562342f24143" 
      ON public.orders ("orderNumber");
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cdaeaafd545a83793ca571d3c89" 
      ON public.order_deliveries (order_id);
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_91fddbe23e927e1e525c152baa3" 
      ON public.departments (code);
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_9c06cbb83feb2f0be6263bd47ee" 
      ON public.branches (code);
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_5af0e4adba5df53e35130e0632b" 
      ON public.checkout_idempotencies (key);
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "REL_f11f9f675827128cf1d7418bc5" 
      ON public.inventory_details (purchase_item_id);
    `);
  }
}
