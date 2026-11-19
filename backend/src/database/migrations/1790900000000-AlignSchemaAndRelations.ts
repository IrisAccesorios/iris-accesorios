import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ============================================================================
 * Migración Definitiva de Remediación - BE-DB-06 (Estrategia BE-DB-05)
 * ============================================================================
 * Objetivos:
 *  1. Alineación estructural, nombres y tipos de datos con TypeORM.
 *  2. Prevalidación y saneamiento de nulos antes de SET NOT NULL.
 *  3. Integridad referencial: FKs (Department->District CASCADE, Compras RESTRICT).
 *  4. Constraints UNIQUE para relaciones 1:1 y CHECK defensivos.
 *  5. Estandarización de auditoría temporal (TIMESTAMP WITH TIME ZONE).
 * ============================================================================
 */
export class AlignSchemaAndRelations1790900000000 implements MigrationInterface {
  name = 'AlignSchemaAndRelations1790900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasExternalTransaction = queryRunner.isTransactionActive;
    if (!hasExternalTransaction) {
      await queryRunner.startTransaction();
    }

    try {
      // 0. Asegurar extensiones
      await queryRunner.query(`
        DO $$
        BEGIN
          BEGIN
            CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
          EXCEPTION WHEN OTHERS THEN
            CREATE OR REPLACE FUNCTION uuid_generate_v4() RETURNS uuid AS $func$
              SELECT gen_random_uuid();
            $func$ LANGUAGE sql;
          END;
        END $$;
      `);

      // 1. Alineación de Nombres y Renames Seguros (Preservando datos)
      await queryRunner.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'supplier_purchase') THEN
            ALTER TABLE "supplier_purchase" RENAME TO "supplier_purchases";
          END IF;

          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'supplier_purchases' AND column_name = 'purchaseDate') THEN
            ALTER TABLE "supplier_purchases" RENAME COLUMN "purchaseDate" TO "purchase_date";
          END IF;

          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'supplier_purchases' AND column_name = 'totalAmount') THEN
            ALTER TABLE "supplier_purchases" RENAME COLUMN "totalAmount" TO "total_amount";
          END IF;

          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'supplier_purchases' AND column_name = 'totalQuantity') THEN
            ALTER TABLE "supplier_purchases" RENAME COLUMN "totalQuantity" TO "total_quantity";
          END IF;

          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'supplier_purchases' AND column_name = 'productName') THEN
            ALTER TABLE "supplier_purchases" RENAME COLUMN "productName" TO "product_name";
          END IF;
        END $$;
      `);

      // 2. Prevalidación y Conversión de Tipos
      await queryRunner.query(`
        DO $$
        DECLARE
          v_invalid_uuids INTEGER;
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_name = 'supplier_purchases' AND column_name = 'created_by' AND data_type IN ('character varying', 'text')
          ) THEN
            SELECT COUNT(*) INTO v_invalid_uuids
            FROM "supplier_purchases"
            WHERE "created_by" IS NOT NULL 
              AND "created_by"::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{8}-[0-9a-f]{12}$';

            IF v_invalid_uuids > 0 THEN
              RAISE EXCEPTION 'PREVALIDACIÓN FALLIDA: Existen % UUIDs inválidos en supplier_purchases.created_by', v_invalid_uuids;
            END IF;

            ALTER TABLE "supplier_purchases" 
            ALTER COLUMN "created_by" TYPE uuid USING "created_by"::uuid;
          END IF;

          IF EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_name = 'supplier_purchases' AND column_name = 'inventory_id' AND data_type IN ('character varying', 'text')
          ) THEN
            ALTER TABLE "supplier_purchases" 
            ALTER COLUMN "inventory_id" TYPE uuid USING NULLIF("inventory_id"::text, '')::uuid;
          END IF;
        END $$;
      `);

      // Conversión de precisión numérica
      await queryRunner.query(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_name = 'supplier_purchases' AND column_name = 'total_amount' AND data_type NOT IN ('numeric')
          ) THEN
            ALTER TABLE "supplier_purchases" 
            ALTER COLUMN "total_amount" TYPE numeric(12,2) USING COALESCE("total_amount"::numeric, 0.00);
          END IF;

          ALTER TABLE "orders" ALTER COLUMN "subtotal" TYPE numeric(12,2) USING COALESCE("subtotal"::numeric, 0.00);
          ALTER TABLE "orders" ALTER COLUMN "discount_total" TYPE numeric(12,2) USING COALESCE("discount_total"::numeric, 0.00);
          ALTER TABLE "orders" ALTER COLUMN "delivery_cost" TYPE numeric(12,2) USING COALESCE("delivery_cost"::numeric, 0.00);
          ALTER TABLE "orders" ALTER COLUMN "total_amount" TYPE numeric(12,2) USING COALESCE("total_amount"::numeric, 0.00);
          ALTER TABLE "order_deliveries" ALTER COLUMN "shipping_total" TYPE numeric(12,2) USING COALESCE("shipping_total"::numeric, 0.00);
        END $$;
      `);

      // 3. Prevalidación de Nulidad y Defaults
      await queryRunner.query(`
        UPDATE "supplier_purchases" SET "product_name" = 'PRODUCTO_NO_ESPECIFICADO' WHERE "product_name" IS NULL;
        UPDATE "supplier_purchases" SET "total_amount" = 0.00 WHERE "total_amount" IS NULL;
        UPDATE "supplier_purchases" SET "total_quantity" = 0 WHERE "total_quantity" IS NULL;

        ALTER TABLE "supplier_purchases" ALTER COLUMN "product_name" SET NOT NULL;
        ALTER TABLE "supplier_purchases" ALTER COLUMN "total_amount" SET NOT NULL;
        ALTER TABLE "supplier_purchases" ALTER COLUMN "total_amount" SET DEFAULT '0.00';
        ALTER TABLE "supplier_purchases" ALTER COLUMN "total_quantity" SET NOT NULL;
        ALTER TABLE "supplier_purchases" ALTER COLUMN "total_quantity" SET DEFAULT 0;

        ALTER TABLE "orders" ALTER COLUMN "subtotal" SET DEFAULT '0.00';
        ALTER TABLE "orders" ALTER COLUMN "discount_total" SET DEFAULT '0.00';
        ALTER TABLE "orders" ALTER COLUMN "delivery_cost" SET DEFAULT '0.00';
        ALTER TABLE "orders" ALTER COLUMN "total_amount" SET DEFAULT '0.00';
        ALTER TABLE "order_deliveries" ALTER COLUMN "shipping_total" SET DEFAULT '0.00';
        ALTER TABLE "users" ALTER COLUMN "total_spent" SET DEFAULT '0.00';

        DO $$
        DECLARE
          v_fallback_user_id uuid;
          v_orphan_count INTEGER;
        BEGIN
          SELECT COUNT(*) INTO v_orphan_count FROM "supplier_purchases" WHERE "created_by" IS NULL;
          IF v_orphan_count > 0 THEN
            SELECT "id" INTO v_fallback_user_id FROM "users" ORDER BY "created_at" ASC LIMIT 1;
            IF v_fallback_user_id IS NOT NULL THEN
              UPDATE "supplier_purchases" SET "created_by" = v_fallback_user_id WHERE "created_by" IS NULL;
            END IF;
          END IF;
          ALTER TABLE "supplier_purchases" ALTER COLUMN "created_by" SET NOT NULL;
        END $$;
      `);

      // 4. PKs y Normalización de ENUM / Status
      await queryRunner.query(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_name = 'supplier_purchases' AND column_name = 'id' AND data_type = 'uuid'
          ) THEN
            ALTER TABLE "supplier_purchases" ALTER COLUMN "id" SET DEFAULT uuid_generate_v4();
          END IF;
        END $$;

        UPDATE "supplier_purchases" 
        SET "status" = 'COMPLETED' 
        WHERE "status" IS NULL OR "status" NOT IN ('PENDIENTE', 'COMPLETED', 'CANCELLED');

        ALTER TABLE "supplier_purchases" ALTER COLUMN "status" TYPE character varying(20);
        ALTER TABLE "supplier_purchases" ALTER COLUMN "status" SET NOT NULL;
        ALTER TABLE "supplier_purchases" ALTER COLUMN "status" SET DEFAULT 'COMPLETED';

        UPDATE "supplier_purchases" 
        SET "type" = 'DIRECT' 
        WHERE "type" IS NULL OR "type" NOT IN ('DIRECT', 'CONSIGNMENT');

        ALTER TABLE "supplier_purchases" ALTER COLUMN "type" TYPE character varying(20);
        ALTER TABLE "supplier_purchases" ALTER COLUMN "type" SET NOT NULL;
        ALTER TABLE "supplier_purchases" ALTER COLUMN "type" SET DEFAULT 'DIRECT';
      `);

      // 5. Auditoría Temporal (TIMESTAMP WITH TIME ZONE)
      await queryRunner.query(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'supplier_purchases'
              AND column_name = 'created_at' AND data_type = 'timestamp without time zone'
          ) THEN
            ALTER TABLE "supplier_purchases" 
            ALTER COLUMN "created_at" TYPE TIMESTAMP WITH TIME ZONE USING "created_at" AT TIME ZONE 'UTC',
            ALTER COLUMN "created_at" SET NOT NULL,
            ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
          END IF;

          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'supplier_purchases'
              AND column_name = 'updated_at' AND data_type = 'timestamp without time zone'
          ) THEN
            ALTER TABLE "supplier_purchases" 
            ALTER COLUMN "updated_at" TYPE TIMESTAMP WITH TIME ZONE USING "updated_at" AT TIME ZONE 'UTC',
            ALTER COLUMN "updated_at" SET NOT NULL,
            ALTER COLUMN "updated_at" SET DEFAULT CURRENT_TIMESTAMP;
          END IF;

          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'supplier_purchases'
              AND column_name = 'deleted_at' AND data_type = 'timestamp without time zone'
          ) THEN
            ALTER TABLE "supplier_purchases" 
            ALTER COLUMN "deleted_at" TYPE TIMESTAMP WITH TIME ZONE USING "deleted_at" AT TIME ZONE 'UTC',
            ALTER COLUMN "deleted_at" DROP DEFAULT;
          ELSIF NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'supplier_purchases'
              AND column_name = 'deleted_at'
          ) THEN
            ALTER TABLE "supplier_purchases" ADD COLUMN "deleted_at" TIMESTAMP WITH TIME ZONE NULL;
          END IF;
        END $$;
      `);

      // 6. Claves Foráneas (FKs)
      await queryRunner.query(`
        DO $$
        DECLARE
          v_orphan_districts INTEGER;
        BEGIN
          -- Department -> District (districts.department_id -> departments.id)
          SELECT COUNT(*) INTO v_orphan_districts
          FROM "districts" d
          LEFT JOIN "departments" dep ON d."department_id" = dep."id"
          WHERE dep."id" IS NULL;

          IF v_orphan_districts > 0 THEN
            RAISE EXCEPTION 'VIOLACIÓN REFERENCIAL: Se encontraron % distritos huérfanos.', v_orphan_districts;
          END IF;

          ALTER TABLE "districts" DROP CONSTRAINT IF EXISTS "FK_c9efcfefbe4be35cf65c15aa313";
          ALTER TABLE "districts" DROP CONSTRAINT IF EXISTS "FK_8ae9b6a1bdcc11025f6cfdb8fff";
          ALTER TABLE "districts" DROP CONSTRAINT IF EXISTS "FK_8ae9b6a1bdcc11025f6cfdb8ff";
          ALTER TABLE "districts" DROP CONSTRAINT IF EXISTS "FK_districts_departments";

          ALTER TABLE "districts"
          ADD CONSTRAINT "FK_c9efcfefbe4be35cf65c15aa313"
          FOREIGN KEY ("department_id")
          REFERENCES "departments"("id")
          ON DELETE CASCADE
          ON UPDATE NO ACTION;

          -- supplier_purchases -> suppliers (RESTRICT)
          ALTER TABLE "supplier_purchases" DROP CONSTRAINT IF EXISTS "FK_839283a834244be65640b1e65e3";
          ALTER TABLE "supplier_purchases"
          ADD CONSTRAINT "FK_839283a834244be65640b1e65e3"
          FOREIGN KEY ("supplier_id")
          REFERENCES "suppliers"("id")
          ON DELETE RESTRICT
          ON UPDATE NO ACTION;

          -- supplier_purchases -> users (RESTRICT)
          ALTER TABLE "supplier_purchases" DROP CONSTRAINT IF EXISTS "FK_e6b43e8b9b8a6ecf77f34bf86a4";
          ALTER TABLE "supplier_purchases"
          ADD CONSTRAINT "FK_e6b43e8b9b8a6ecf77f34bf86a4"
          FOREIGN KEY ("created_by")
          REFERENCES "users"("id")
          ON DELETE RESTRICT
          ON UPDATE NO ACTION;

          -- orders -> customers (SET NULL)
          ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "FK_772d0ce0473ac2ccfa26060dbe9";
          ALTER TABLE "orders"
          ADD CONSTRAINT "FK_772d0ce0473ac2ccfa26060dbe9"
          FOREIGN KEY ("customer_id")
          REFERENCES "customers"("id")
          ON DELETE SET NULL
          ON UPDATE NO ACTION;

          -- orders -> guest_customers (SET NULL)
          ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "FK_2f916ebd21611fb8a6911ade4d6";
          ALTER TABLE "orders"
          ADD CONSTRAINT "FK_2f916ebd21611fb8a6911ade4d6"
          FOREIGN KEY ("guest_customer_id")
          REFERENCES "guest_customers"("id")
          ON DELETE SET NULL
          ON UPDATE NO ACTION;
        END $$;
      `);

      // 7. Restricciones UNIQUE (Cardinalidad 1:1 y Unicidad de negocio)
      await queryRunner.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_departments_code') THEN
            ALTER TABLE "departments" ADD CONSTRAINT "UQ_departments_code" UNIQUE ("code");
          END IF;

          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_order_deliveries_order_id') THEN
            ALTER TABLE "order_deliveries" ADD CONSTRAINT "UQ_order_deliveries_order_id" UNIQUE ("order_id");
          END IF;

          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_payments_order_id') THEN
            ALTER TABLE "payments" ADD CONSTRAINT "UQ_payments_order_id" UNIQUE ("order_id");
          END IF;

          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_inventory_details_purchase_item_id') THEN
            ALTER TABLE "inventory_details" ADD CONSTRAINT "UQ_inventory_details_purchase_item_id" UNIQUE ("purchase_item_id");
          END IF;
        END $$;
      `);

      // 8. Restricciones CHECK
      await queryRunner.query(`
        UPDATE "orders" SET "subtotal" = 0.00 WHERE "subtotal" < 0;
        UPDATE "orders" SET "discount_total" = 0.00 WHERE "discount_total" < 0;
        UPDATE "orders" SET "delivery_cost" = 0.00 WHERE "delivery_cost" < 0;
        UPDATE "orders" SET "total_amount" = 0.00 WHERE "total_amount" < 0;
        UPDATE "supplier_purchases" SET "total_amount" = 0.00 WHERE "total_amount" < 0;
        UPDATE "supplier_purchases" SET "total_quantity" = 0 WHERE "total_quantity" < 0;

        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_supplier_purchases_amounts') THEN
            ALTER TABLE "supplier_purchases"
            ADD CONSTRAINT "CHK_supplier_purchases_amounts"
            CHECK ("total_amount" >= 0 AND "total_quantity" >= 0);
          END IF;

          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_orders_non_negative_amounts') THEN
            ALTER TABLE "orders"
            ADD CONSTRAINT "CHK_orders_non_negative_amounts"
            CHECK (
              "subtotal" >= 0 AND
              "discount_total" >= 0 AND
              "delivery_cost" >= 0 AND
              "total_amount" >= 0
            );
          END IF;

          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_orders_customer_reference') THEN
            ALTER TABLE "orders"
            ADD CONSTRAINT "CHK_orders_customer_reference"
            CHECK ("customer_id" IS NOT NULL OR "guest_customer_id" IS NOT NULL);
          END IF;
        END $$;
      `);

      if (!hasExternalTransaction) {
        await queryRunner.commitTransaction();
      }
    } catch (error) {
      if (!hasExternalTransaction) {
        await queryRunner.rollbackTransaction();
      }
      throw error;
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const hasExternalTransaction = queryRunner.isTransactionActive;
    if (!hasExternalTransaction) {
      await queryRunner.startTransaction();
    }

    try {
      // 1. Revertir CHECK constraints
      await queryRunner.query(`
        ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "CHK_orders_customer_reference";
        ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "CHK_orders_non_negative_amounts";
        ALTER TABLE "supplier_purchases" DROP CONSTRAINT IF EXISTS "CHK_supplier_purchases_amounts";
      `);

      // 2. Revertir UNIQUE constraints
      await queryRunner.query(`
        ALTER TABLE "inventory_details" DROP CONSTRAINT IF EXISTS "UQ_inventory_details_purchase_item_id";
        ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "UQ_payments_order_id";
        ALTER TABLE "order_deliveries" DROP CONSTRAINT IF EXISTS "UQ_order_deliveries_order_id";
        ALTER TABLE "departments" DROP CONSTRAINT IF EXISTS "UQ_departments_code";
      `);

      // 3. Revertir Claves Foráneas
      await queryRunner.query(`
        ALTER TABLE "supplier_purchases" DROP CONSTRAINT IF EXISTS "FK_e6b43e8b9b8a6ecf77f34bf86a4";
        ALTER TABLE "supplier_purchases"
        ADD CONSTRAINT "FK_e6b43e8b9b8a6ecf77f34bf86a4"
        FOREIGN KEY ("created_by")
        REFERENCES "users"("id")
        ON DELETE SET NULL
        ON UPDATE NO ACTION;

        ALTER TABLE "districts" DROP CONSTRAINT IF EXISTS "FK_c9efcfefbe4be35cf65c15aa313";
      `);

      // 4. Revertir auditoría temporal a timestamp without time zone
      await queryRunner.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'supplier_purchases' AND column_name = 'created_at') THEN
            ALTER TABLE "supplier_purchases" 
            ALTER COLUMN "created_at" TYPE TIMESTAMP WITHOUT TIME ZONE;
          END IF;

          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'supplier_purchases' AND column_name = 'updated_at') THEN
            ALTER TABLE "supplier_purchases" 
            ALTER COLUMN "updated_at" TYPE TIMESTAMP WITHOUT TIME ZONE;
          END IF;
        END $$;
      `);

      // 5. Revertir defaults y nulidad reversible
      await queryRunner.query(`
        ALTER TABLE "supplier_purchases" ALTER COLUMN "product_name" DROP NOT NULL;
        ALTER TABLE "supplier_purchases" ALTER COLUMN "created_by" DROP NOT NULL;
      `);

      /* 
       * NOTA DBA DE CAMBIOS IRREVERSIBLES:
       * Los datos saneados (conversión de nulos a defaults y casteos numéricos)
       * se mantienen para proteger la integridad relacional de la BD. 
       * Para una regresión destructiva a estados inconsistentes previos,
       * debe emplearse la restauración completa desde el backup oficial de BE-DB-11.
       */

      if (!hasExternalTransaction) {
        await queryRunner.commitTransaction();
      }
    } catch (error) {
      if (!hasExternalTransaction) {
        await queryRunner.rollbackTransaction();
      }
      throw error;
    }
  }
}
