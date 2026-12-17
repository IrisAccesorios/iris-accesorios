import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1790873923138 implements MigrationInterface {
  name = 'InitialSchema1790873923138';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Seguridad en BD existentes: si InitialSchema figura pendiente y ya hay
    // tablas del sistema, no repetir DDL histórico con DROP/ADD COLUMN.
    // Una BD existente requiere que se recupere su historial de migrations
    // o se establezca un baseline tras inspeccionar su esquema real.
    const tablasIniciales = [
      'branches',
      'cart_items',
      'carts',
      'categories',
      'checkout_idempotencies',
      'content_about_us_block',
      'content_about_us_page',
      'content_footer_config',
      'content_hero_banner',
      'content_legal_document',
      'content_logo_config',
      'content_media_asset',
      'content_service',
      'customer_addresses',
      'customer_favorites',
      'customer_notifications',
      'customers',
      'departments',
      'districts',
      'ecommerce_auth_sessions',
      'ecommerce_customer_addresses',
      'guest_customers',
      'inventories',
      'inventory_details',
      'inventory_movements',
      'inventory_reservations',
      'notifications',
      'order_deliveries',
      'order_items',
      'order_status_history',
      'orders',
      'password_reset_tokens',
      'payments',
      'permissions',
      'product_images',
      'product_tags',
      'product_variant_configs',
      'products',
      'purchase_status_history',
      'refresh_tokens',
      'role_permissions',
      'roles',
      'supplier_purchase_items',
      'supplier_purchases',
      'suppliers',
      'user_roles',
      'users',
    ];
    const tablasExistentes: Array<{ table_name: string }> =
      await queryRunner.query(
        `SELECT c.relname AS table_name
             FROM pg_catalog.pg_class AS c
             JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
            WHERE n.nspname = current_schema()
              AND c.relkind IN ('r', 'p')
              AND c.relname = ANY($1::text[])
            ORDER BY c.relname`,
        [tablasIniciales],
      );
    if (tablasExistentes.length > 0) {
      throw new Error(
        'SEGURIDAD: InitialSchema figura pendiente, pero la BD ya contiene ' +
          'tablas existentes (' +
          tablasExistentes.map((r) => r.table_name).join(', ') +
          '). ' +
          'No se ejecutó ningún cambio. Restaure/verifique el historial real de ' +
          'TypeORM migrations antes de migrar: NO borre tablas y NO marque ' +
          'migraciones como aplicadas sin comprobar el esquema.',
      );
    }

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
    await queryRunner.query(
      `CREATE TABLE "districts" ("id" SERIAL NOT NULL, "name" character varying(100) NOT NULL, "department_id" integer NOT NULL, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_972a72ff4e3bea5c7f43a2b98af" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8ae9b6a1bdcc11025f6cfdb8ff" ON "districts" ("department_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "departments" ("id" SERIAL NOT NULL, "name" character varying(100) NOT NULL, "code" character varying(10) NOT NULL, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "UQ_91fddbe23e927e1e525c152baa3" UNIQUE ("code"), CONSTRAINT "PK_839517a681a86bb84cbcc6a1e9d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "ecommerce_customer_addresses" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "customer_id" uuid NOT NULL, "department_id" integer NOT NULL, "district_id" integer NOT NULL, "city" character varying(100), "address_line" text NOT NULL, "label" character varying(50) NOT NULL, "recipient_name" character varying(150), "phone" character varying(20), "reference" text, "is_default" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_1b8f1b1f6b1a95c904828a01479" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "ecommerce_auth_sessions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "customer_id" uuid NOT NULL, "refresh_token_hash" character varying(255) NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "revoked_at" TIMESTAMP WITH TIME ZONE, "last_used_at" TIMESTAMP WITH TIME ZONE, "user_agent" text, "ip_hash" character varying(64), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_987980d4112ae45aa4e6007aac0" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_dc667fc624d05072ff8a2fe6ad" ON "ecommerce_auth_sessions" ("revoked_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_fbe9f6268954acc8b6c3dcf0b5" ON "ecommerce_auth_sessions" ("expires_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_1c406e5b4b9f5eae3cba325a90" ON "ecommerce_auth_sessions" ("customer_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "supplier_purchases" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "supplier_id" uuid NOT NULL, "status" character varying(50) NOT NULL DEFAULT 'PENDIENTE', "type" character varying(50) NOT NULL DEFAULT 'PENDIENTE', "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_4c64543c5c0934a781b349117c5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "suppliers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(150) NOT NULL, "contact_name" character varying(150), "phone" character varying(30), "email" character varying(150), "address" text, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP, CONSTRAINT "UQ_5b5720d9645cee7396595a16c93" UNIQUE ("name"), CONSTRAINT "PK_b70ac51766a9e3144f778cfe81e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "categories" ("id" SERIAL NOT NULL, "nombre" character varying NOT NULL, "descripcion" text, CONSTRAINT "PK_24dbc6126a28ff948da33e97d3b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "supplier_purchase_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "purchase_id" uuid NOT NULL, "sku" character varying(100) NOT NULL, "size" character varying(50) NOT NULL, "color" character varying(7) NOT NULL, "quantity" integer NOT NULL, "unit_cost" numeric(10,2) NOT NULL, "subtotal" numeric(12,2) NOT NULL, "inventory_detail_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_6097ff692c92a7a965afc64bf24" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_7bb0dbf021a8e44bf92569723b" ON "supplier_purchase_items" ("purchase_id", "sku") `,
    );
    await queryRunner.query(
      `CREATE TABLE "purchase_status_history" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "purchase_id" uuid NOT NULL, "from_status" character varying(20), "to_status" character varying(20) NOT NULL, "changed_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_9bef6b5d011d3da4b58ba0fd849" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "inventory_details" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "sku" character varying(100) NOT NULL, "size" character varying(50) NOT NULL, "color" character varying(7) NOT NULL, "stock" integer NOT NULL DEFAULT '0', "unit_cost" numeric(10,2) NOT NULL DEFAULT '0', "min_stock" integer NOT NULL DEFAULT '0', "inventory_id" uuid NOT NULL, "purchase_item_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_bbe72ff23c8d75eb4bb6c4d191f" UNIQUE ("sku"), CONSTRAINT "REL_f11f9f675827128cf1d7418bc5" UNIQUE ("purchase_item_id"), CONSTRAINT "color_hex_format" CHECK (color ~ '^#[0-9a-fA-F]{6}$'), CONSTRAINT "min_stock_non_negative" CHECK (min_stock >= 0), CONSTRAINT "unit_cost_non_negative" CHECK (unit_cost >= 0), CONSTRAINT "stock_non_negative" CHECK (stock >= 0), CONSTRAINT "PK_683768d20320aec50b45e7b0e7f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_634d300a22785103ea37759377" ON "inventory_details" ("inventory_id", "size", "color") `,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.inventory_gender_enum') IS NULL THEN
              CREATE TYPE "public"."inventory_gender_enum" AS ENUM('FEMALE', 'MALE', 'UNISEX');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.inventory_gender_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['FEMALE', 'MALE', 'UNISEX']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.inventory_gender_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.inventories_status_enum') IS NULL THEN
              CREATE TYPE "public"."inventories_status_enum" AS ENUM('ACTIVE', 'LOW_STOCK', 'OUT_OF_STOCK');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.inventories_status_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['ACTIVE', 'LOW_STOCK', 'OUT_OF_STOCK']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.inventories_status_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE "inventories" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "product_name" character varying(200) NOT NULL, "brand" character varying(100) NOT NULL, "gender" "public"."inventory_gender_enum", "main_image_url" character varying(500), "status" "public"."inventories_status_enum" NOT NULL DEFAULT 'ACTIVE', "supplier_id" uuid, "category_id" integer, "purchase_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "stock" numeric(12,4) NOT NULL DEFAULT '0', "reserved" numeric(12,4) NOT NULL DEFAULT '0', "product_id" uuid, "created_by" uuid, CONSTRAINT "REL_5f8ef4645f837ca835e90d78c5" UNIQUE ("purchase_id"), CONSTRAINT "REL_92fc0c77bab4a656b9619322c6" UNIQUE ("product_id"), CONSTRAINT "PK_7b1946392ffdcb50cfc6ac78c0e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_efd425ab4b2785296c01ac6780" ON "inventories" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3bed26289926c1ad4a08d4c728" ON "inventories" ("supplier_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_85e09f62b3421df796c3eb3f68" ON "inventories" ("category_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_fec544b61606dfdf6e6a3fbac8" ON "inventories" ("created_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "product_images" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "product_id" uuid NOT NULL, "image_url" character varying(500) NOT NULL, "sort_order" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_1974264ea7265989af8392f63a1" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "product_tags" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "product_id" uuid NOT NULL, "tag" character varying(50) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_e96bca3cd7a592009f2c9dc6f3e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "product_variant_configs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "product_id" uuid NOT NULL, "inventory_detail_id" uuid NOT NULL, "min_stock" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a04bb3d8fc6d85e963e86f680e2" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.products_status_enum') IS NULL THEN
              CREATE TYPE "public"."products_status_enum" AS ENUM('DRAFT', 'ACTIVE', 'PAUSED', 'DISCONTINUED');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.products_status_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['DRAFT', 'ACTIVE', 'PAUSED', 'DISCONTINUED']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.products_status_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE "products" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "inventory_id" uuid, "commercial_name" character varying(200) NOT NULL, "description" text, "sale_price" numeric(10,2) NOT NULL, "discount" numeric(5,2) DEFAULT '0', "discount_ends_at" TIMESTAMP WITH TIME ZONE, "discount_starts_at" TIMESTAMP WITH TIME ZONE, "status" "public"."products_status_enum" NOT NULL DEFAULT 'DRAFT', "is_published" boolean NOT NULL DEFAULT false, "published_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_834b52ac77bc55fc5d0eb014ae2" UNIQUE ("inventory_id"), CONSTRAINT "REL_834b52ac77bc55fc5d0eb014ae" UNIQUE ("inventory_id"), CONSTRAINT "PK_0806c755e0aca124e67c0cf6d7d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_89e3b22b462d6443591a1ced4b" ON "products" ("discount_ends_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_0166bf08eec9642fecc5da3c9d" ON "products" ("discount_starts_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_995d8194c43edfc98838cabc5a" ON "products" ("created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_166502bbaa3dfc7a5a7ac62c64" ON "products" ("sale_price") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8ac043ccf58c995ad2dda67ece" ON "products" ("is_published") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_1846199852a695713b1f8f5e9a" ON "products" ("status") `,
    );
    await queryRunner.query(
      `CREATE TABLE "customer_favorites" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "customer_id" uuid NOT NULL, "product_id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_customer_favorite_customer_product" UNIQUE ("customer_id", "product_id"), CONSTRAINT "PK_3e8950680a859b0c95a40da0553" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_customer_favorite_product_id" ON "customer_favorites" ("product_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_customer_favorite_customer_id" ON "customer_favorites" ("customer_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "order_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "quantity" integer NOT NULL, "unitPrice" numeric(12,2) NOT NULL, "sale_price_snapshot" numeric(10,2) NOT NULL DEFAULT '0', "discount_snapshot" numeric(5,2) DEFAULT '0', "subtotal" numeric(12,2) NOT NULL DEFAULT '0', "size" character varying(50), "color" character varying(50), "sku" character varying(100), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "orderId" uuid, "productId" uuid, CONSTRAINT "PK_005269d8574e6fac0493715c308" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_order_items_order_id" ON "order_items" ("orderId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "branches" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying(50) NOT NULL, "name" character varying(150) NOT NULL, "address" character varying(255), "phone" character varying(30), "is_active" boolean NOT NULL DEFAULT true, "allows_pickup" boolean NOT NULL DEFAULT false, "department_id" integer, "district_id" integer, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_9c06cbb83feb2f0be6263bd47ee" UNIQUE ("code"), CONSTRAINT "PK_7f37d3b42defea97f1df0d19535" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_9c06cbb83feb2f0be6263bd47e" ON "branches" ("code") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_eb489272bc0a68c44695e24ff5" ON "branches" ("is_active") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3b66be0fa37c3f4e1c3856b7be" ON "branches" ("allows_pickup") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_bc519a7d49eb55482272f4584a" ON "branches" ("department_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b5775a1b5284814e6874a8124d" ON "branches" ("district_id") `,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.order_deliveries_delivery_type_enum') IS NULL THEN
              CREATE TYPE "public"."order_deliveries_delivery_type_enum" AS ENUM('HOME_DELIVERY', 'STORE_PICKUP');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.order_deliveries_delivery_type_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['HOME_DELIVERY', 'STORE_PICKUP']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.order_deliveries_delivery_type_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE "order_deliveries" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "order_id" uuid NOT NULL, "delivery_type" "public"."order_deliveries_delivery_type_enum" NOT NULL, "trackingNumber" character varying, "estimatedDeliveryDate" date, "department_id" character varying(50), "district_id" character varying(50), "department_name" character varying(100), "district_name" character varying(100), "city" character varying(100), "address_line" character varying(255), "branch_id" uuid, "branch_name" character varying(100), "branch_address" character varying(255), "branch_phone" character varying(50), "shipping_total" numeric(12,2) NOT NULL DEFAULT '0.00', "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_cdaeaafd545a83793ca571d3c89" UNIQUE ("order_id"), CONSTRAINT "REL_cdaeaafd545a83793ca571d3c8" UNIQUE ("order_id"), CONSTRAINT "PK_5b7398f333a716f83e82d8679d7" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "guest_customers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying NOT NULL, "name" character varying, "phone" character varying, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_0a9ac17dd8672956c110de98427" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "order_status_history" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "status_before" character varying(50), "status_after" character varying(50) NOT NULL, "changed_by_id" uuid, "notes" text, "changed_at" TIMESTAMP NOT NULL DEFAULT now(), "order_id" uuid, CONSTRAINT "PK_e6c66d853f155531985fc4f6ec8" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.payments_payment_method_enum') IS NULL THEN
              CREATE TYPE "public"."payments_payment_method_enum" AS ENUM('CARD', 'PAY_AT_STORE');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.payments_payment_method_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['CARD', 'PAY_AT_STORE']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.payments_payment_method_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.payments_status_enum') IS NULL THEN
              CREATE TYPE "public"."payments_status_enum" AS ENUM('PENDING', 'APPROVED', 'FAILED', 'CANCELLED', 'REFUNDED');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.payments_status_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['PENDING', 'APPROVED', 'FAILED', 'CANCELLED', 'REFUNDED']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.payments_status_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE "payments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "order_id" uuid NOT NULL, "payment_method" "public"."payments_payment_method_enum" NOT NULL, "status" "public"."payments_status_enum" NOT NULL DEFAULT 'PENDING', "amount" numeric(12,2) NOT NULL, "currency" character varying(10) NOT NULL DEFAULT 'USD', "external_reference" character varying(255), "transaction_id" character varying(255), "card_last_four" character varying(4), "card_brand" character varying(50), "response_code" character varying(50), "approved_at" TIMESTAMP WITH TIME ZONE, "failed_at" TIMESTAMP WITH TIME ZONE, "refunded_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_b2f7b823a21562eeca20e72b006" UNIQUE ("order_id"), CONSTRAINT "REL_b2f7b823a21562eeca20e72b00" UNIQUE ("order_id"), CONSTRAINT "payments_amount_non_negative" CHECK ("amount" >= 0), CONSTRAINT "PK_197ab7af18c93fbb0c9b28b4a59" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b2f7b823a21562eeca20e72b00" ON "payments" ("order_id") `,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.orders_status_enum') IS NULL THEN
              CREATE TYPE "public"."orders_status_enum" AS ENUM('NEW', 'PENDING', 'ON_ROUTE', 'READY_FOR_PICKUP', 'DELIVERED', 'CANCELLED');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.orders_status_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['NEW', 'PENDING', 'ON_ROUTE', 'READY_FOR_PICKUP', 'DELIVERED', 'CANCELLED']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.orders_status_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.orders_delivery_method_enum') IS NULL THEN
              CREATE TYPE "public"."orders_delivery_method_enum" AS ENUM('HOME_DELIVERY', 'PICKUP');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.orders_delivery_method_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['HOME_DELIVERY', 'PICKUP']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.orders_delivery_method_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE "orders" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "orderNumber" character varying(8) NOT NULL, "subtotal" numeric(12,2) NOT NULL DEFAULT '0.00', "discount_total" numeric(12,2) NOT NULL DEFAULT '0.00', "delivery_cost" numeric(12,2) NOT NULL DEFAULT '0.00', "total_amount" numeric(12,2) NOT NULL DEFAULT '0.00', "status" "public"."orders_status_enum" NOT NULL DEFAULT 'NEW', "delivery_method" "public"."orders_delivery_method_enum" NOT NULL DEFAULT 'HOME_DELIVERY', "customer_id" uuid, "guest_customer_id" uuid, "customer_email" character varying(150), "customer_name" character varying(150), "customer_phone" character varying(50), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "payment_deadline" TIMESTAMP WITH TIME ZONE, "guest_order_access_token_hash" character varying(64), "customer_metrics_counted_at" TIMESTAMP WITH TIME ZONE, "contact_snapshot" jsonb, CONSTRAINT "UQ_59b0c3b34ea0fa5562342f24143" UNIQUE ("orderNumber"), CONSTRAINT "orders_totals_non_negative" CHECK ("subtotal" >= 0 AND "discount_total" >= 0 AND "delivery_cost" >= 0 AND "total_amount" >= 0), CONSTRAINT "PK_710e2d4957aa5878dfe94e4ac2f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_orders_order_number" ON "orders" ("orderNumber") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_orders_customer_created_at" ON "orders" ("customer_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "customers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "full_name" character varying(150) NOT NULL, "dui" character varying(20) NOT NULL, "email" character varying(150) NOT NULL, "phone" character varying(20) NOT NULL, "password_hash" character varying(255) NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "last_order_at" TIMESTAMP WITH TIME ZONE, "total_spent" numeric(10,2) NOT NULL DEFAULT '0', "total_orders" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_cc2cf0dea787b2cb025341bb7f1" UNIQUE ("dui"), CONSTRAINT "UQ_8536b8b85c06969f84f0c098b03" UNIQUE ("email"), CONSTRAINT "PK_133ec679a801fab5e070f73d3ea" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cart_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "cart_id" uuid NOT NULL, "product_id" uuid NOT NULL, "variant_id" uuid NOT NULL, "quantity" integer NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_cart_item_cart_variant" UNIQUE ("cart_id", "variant_id"), CONSTRAINT "CHK_cart_item_quantity_positive" CHECK (quantity > 0), CONSTRAINT "PK_6fccf5ec03c172d27a28a82928b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6385a745d9e12a89b859bb2562" ON "cart_items" ("cart_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_30e89257a105eab7648a35c7fc" ON "cart_items" ("product_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ede780fc2b865d1d1323e59803" ON "cart_items" ("variant_id") `,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.carts_status_enum') IS NULL THEN
              CREATE TYPE "public"."carts_status_enum" AS ENUM('ACTIVE', 'CHECKED_OUT', 'ABANDONED');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.carts_status_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['ACTIVE', 'CHECKED_OUT', 'ABANDONED']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.carts_status_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE "carts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "customer_id" uuid, "guest_token_hash" character varying(255), "status" "public"."carts_status_enum" NOT NULL DEFAULT 'ACTIVE', "expires_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_cart_owner_xor" CHECK ((customer_id IS NOT NULL AND guest_token_hash IS NULL) OR (customer_id IS NULL AND guest_token_hash IS NOT NULL)), CONSTRAINT "PK_b5f695a59f5ebb50af3c8160816" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5a9dade7a4baafc128f8e0d804" ON "carts" ("customer_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ea2ae6e854bc35334e864f4dad" ON "carts" ("guest_token_hash") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2ac9384d46d2c642a3855a7ea2" ON "carts" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_43c12e63de56cae6991c9c59ab" ON "carts" ("expires_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "permissions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying(100) NOT NULL, "description" character varying(255), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_8dad765629e83229da6feda1c1d" UNIQUE ("code"), CONSTRAINT "PK_920331560282b8bd21bb02290df" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "roles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(80) NOT NULL, "description" character varying(255), "is_system" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_648e3f5447f725579d7d4ffdfb7" UNIQUE ("name"), CONSTRAINT "PK_c1433d71a4838793a49dcad46ab" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "password_reset_tokens" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "token_hash" character varying(255) NOT NULL, "used" boolean NOT NULL DEFAULT false, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d16bebd73e844c48bca50ff8d3d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "refresh_tokens" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "token_hash" character varying(255) NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "revoked" boolean NOT NULL DEFAULT false, "replaced_by_token_hash" character varying(255), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_7d8bee0204106019488c4c50ffa" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b85ba602ae65eb5813f09e3cec" ON "refresh_tokens" ("user_id", "revoked") `,
    );
    await queryRunner.query(
      `CREATE TABLE "customer_addresses" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "departmentId" character varying(10) NOT NULL, "districtId" character varying(10) NOT NULL, "city" character varying(100) NOT NULL, "addressLine" character varying(255) NOT NULL, "is_default" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_336bda7b0a0cd04241f719fc834" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "first_name" character varying(100) NOT NULL, "last_name" character varying(100) NOT NULL, "email" character varying(150) NOT NULL, "password_hash" character varying(255) NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "isBlocked" boolean NOT NULL DEFAULT false, "must_change_password" boolean NOT NULL DEFAULT true, "failed_login_attempts" smallint NOT NULL DEFAULT '0', "locked_until" TIMESTAMP WITH TIME ZONE, "token_version" integer NOT NULL DEFAULT '0', "total_orders" integer NOT NULL DEFAULT '0', "total_spent" numeric(12,2) NOT NULL DEFAULT '0.00', "last_order_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.checkout_idempotencies_source_enum') IS NULL THEN
              CREATE TYPE "public"."checkout_idempotencies_source_enum" AS ENUM('CART', 'BUY_NOW');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.checkout_idempotencies_source_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['CART', 'BUY_NOW']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.checkout_idempotencies_source_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.checkout_idempotencies_status_enum') IS NULL THEN
              CREATE TYPE "public"."checkout_idempotencies_status_enum" AS ENUM('PROCESSING', 'COMPLETED');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.checkout_idempotencies_status_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['PROCESSING', 'COMPLETED']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.checkout_idempotencies_status_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE "checkout_idempotencies" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "key" uuid NOT NULL, "request_hash" character varying(64) NOT NULL, "source" "public"."checkout_idempotencies_source_enum", "cart_id" uuid, "customer_id" uuid, "order_id" uuid, "response" jsonb, "status" "public"."checkout_idempotencies_status_enum" NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_5af0e4adba5df53e35130e0632b" UNIQUE ("key"), CONSTRAINT "PK_e883c654195fb234737b16f9532" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_5af0e4adba5df53e35130e0632" ON "checkout_idempotencies" ("key") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cba3b1d52305bfb1e558487a8b" ON "checkout_idempotencies" ("cart_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_1b6c980e2c32eceac23a9d11f9" ON "checkout_idempotencies" ("customer_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b1c68d9ff758899778ac16710f" ON "checkout_idempotencies" ("order_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f2363bb9bebdfbee8425e6a5f4" ON "checkout_idempotencies" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_55c540e6e831eaa1aa7431ece7" ON "checkout_idempotencies" ("expires_at") `,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.notification_priority_enum') IS NULL THEN
              CREATE TYPE "public"."notification_priority_enum" AS ENUM('HIGH', 'MEDIUM', 'LOW');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.notification_priority_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['HIGH', 'MEDIUM', 'LOW']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.notification_priority_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.notification_status_enum') IS NULL THEN
              CREATE TYPE "public"."notification_status_enum" AS ENUM('NEW', 'IN_REVIEW', 'RESOLVED');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.notification_status_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['NEW', 'IN_REVIEW', 'RESOLVED']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.notification_status_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE "notifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "module" character varying(50) NOT NULL, "type" character varying(80) NOT NULL, "title" character varying(160) NOT NULL, "message" text NOT NULL, "priority" "public"."notification_priority_enum" NOT NULL DEFAULT 'MEDIUM', "status" "public"."notification_status_enum" NOT NULL DEFAULT 'NEW', "is_read" boolean NOT NULL DEFAULT false, "read_at" TIMESTAMP WITH TIME ZONE, "reference_id" uuid, "reference_type" character varying(80), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_6a72c3c0f683f6462415e653c3a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_reference" ON "notifications" ("reference_type", "reference_id") WHERE "reference_id" IS NOT NULL AND "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_status" ON "notifications" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_priority" ON "notifications" ("priority") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_module" ON "notifications" ("module") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_user_read_created" ON "notifications" ("user_id", "is_read", "created_at") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_user_created" ON "notifications" ("user_id", "created_at") `,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.customer_notifications_type_enum') IS NULL THEN
              CREATE TYPE "public"."customer_notifications_type_enum" AS ENUM('ORDER_STATUS_CHANGED', 'FAVORITE_PRICE_DROPPED', 'SYSTEM_ANNOUNCEMENT');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.customer_notifications_type_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['ORDER_STATUS_CHANGED', 'FAVORITE_PRICE_DROPPED', 'SYSTEM_ANNOUNCEMENT']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.customer_notifications_type_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE "customer_notifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "customer_id" uuid NOT NULL, "order_id" uuid, "product_id" uuid, "type" "public"."customer_notifications_type_enum" NOT NULL DEFAULT 'SYSTEM_ANNOUNCEMENT', "title" character varying(150) NOT NULL, "message" text NOT NULL, "metadata" jsonb, "action_url" character varying(255), "is_read" boolean NOT NULL DEFAULT false, "read_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_b6416d72cbf3a2cd898641318c1" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_customer_notifications_product_id" ON "customer_notifications" ("product_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_customer_notifications_order_id" ON "customer_notifications" ("order_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_customer_notifications_customer_is_read" ON "customer_notifications" ("customer_id", "is_read") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_customer_notifications_customer_type_created" ON "customer_notifications" ("customer_id", "type", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_customer_notifications_customer_created" ON "customer_notifications" ("customer_id", "created_at") `,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.inventory_reservations_status_enum') IS NULL THEN
              CREATE TYPE "public"."inventory_reservations_status_enum" AS ENUM('ACTIVE', 'CONSUMED', 'RELEASED');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.inventory_reservations_status_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['ACTIVE', 'CONSUMED', 'RELEASED']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.inventory_reservations_status_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE "inventory_reservations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "order_id" uuid NOT NULL, "product_id" uuid NOT NULL, "inventory_id" uuid NOT NULL, "quantity" integer NOT NULL DEFAULT '0', "status" "public"."inventory_reservations_status_enum" NOT NULL DEFAULT 'ACTIVE', "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_af438c0ce596eea6c4d472a0489" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f18e859e07c6a1a4f335088649" ON "inventory_reservations" ("order_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d85e1601a356116065b4228e49" ON "inventory_reservations" ("product_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_133111c3075072ba9590e4d273" ON "inventory_reservations" ("inventory_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_02ad1b333b3e81ca6ea91345fa" ON "inventory_reservations" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4fce449d8632c522204f5203d5" ON "inventory_reservations" ("expires_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_48572f0cf85c7c6625299e49f3" ON "inventory_reservations" ("order_id", "status") `,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.inventory_movements_type_enum') IS NULL THEN
              CREATE TYPE "public"."inventory_movements_type_enum" AS ENUM('Entrada', 'Salida');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.inventory_movements_type_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['Entrada', 'Salida']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.inventory_movements_type_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.inventory_movement_channel_enum') IS NULL THEN
              CREATE TYPE "public"."inventory_movement_channel_enum" AS ENUM('TIENDA_FISICA', 'ECOMMERCE');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.inventory_movement_channel_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['TIENDA_FISICA', 'ECOMMERCE']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.inventory_movement_channel_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE "inventory_movements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "type" "public"."inventory_movements_type_enum" NOT NULL, "quantity" numeric(12,4) NOT NULL, "stock_before" numeric(12,4) NOT NULL, "stock_after" numeric(12,4) NOT NULL, "notes" character varying(255), "reference_id" uuid, "channel" "public"."inventory_movement_channel_enum" NOT NULL DEFAULT 'TIENDA_FISICA', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "product_id" uuid, "created_by" uuid, "inventory_detail_id" uuid, CONSTRAINT "PK_d7597827c1dcffae889db3ab873" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "content_media_asset" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "storage_key" character varying(255) NOT NULL, "original_name" character varying(255) NOT NULL, "mime_type" character varying(120) NOT NULL, "extension" character varying(30) NOT NULL, "size_bytes" bigint NOT NULL, "width_px" integer, "height_px" integer, "public_url" character varying(1000) NOT NULL, "checksum_sha256" character varying(64), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_870fabbde7444c52f68f22c0f12" UNIQUE ("storage_key"), CONSTRAINT "CHK_content_media_asset_size_bytes" CHECK ("size_bytes" > 0), CONSTRAINT "PK_24530acd941ad92d7cf64fb5211" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_content_media_asset_mime_type" ON "content_media_asset" ("mime_type") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_content_media_asset_checksum_sha256" ON "content_media_asset" ("checksum_sha256") `,
    );
    await queryRunner.query(
      `CREATE TABLE "content_service" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "image_asset_id" uuid, "title" character varying(120) NOT NULL, "description" character varying(1000) NOT NULL, "position" smallint NOT NULL, "status" character varying(20) NOT NULL DEFAULT 'DRAFT', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "chk_content_service_status" CHECK ("status" IN ('DRAFT', 'PUBLISHED')), CONSTRAINT "chk_content_service_position" CHECK ("position" BETWEEN 1 AND 6), CONSTRAINT "PK_28b056e01f5578437843976f67d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_content_service_image_asset_id" ON "content_service" ("image_asset_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_content_service_deleted_at" ON "content_service" ("deleted_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_content_service_status_pos" ON "content_service" ("status", "position") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_content_service_position" ON "content_service" ("position") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "content_logo_config" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "singleton_key" smallint NOT NULL DEFAULT '1', "image_asset_id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_logo_singleton" CHECK ("singleton_key" = 1), CONSTRAINT "PK_bf33a585dbbd69df4848ab832c5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_logo_image_asset_id" ON "content_logo_config" ("image_asset_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_logo_singleton" ON "content_logo_config" ("singleton_key") `,
    );
    await queryRunner.query(
      `CREATE TABLE "content_legal_document" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "type" character varying(20) NOT NULL, "draft_content" jsonb NOT NULL, "published_content" jsonb, "status" character varying(20) NOT NULL DEFAULT 'DRAFT', "published_at" TIMESTAMP WITH TIME ZONE, "last_updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_bdbfa3502a55954af8466b02aeb" UNIQUE ("type"), CONSTRAINT "chk_content_legal_doc_status" CHECK ("status" IN ('DRAFT', 'PUBLISHED')), CONSTRAINT "chk_content_legal_doc_type" CHECK ("type" IN ('TERMS', 'PRIVACY')), CONSTRAINT "PK_36c99010e2b3576db3c56db9d86" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_content_legal_document_type" ON "content_legal_document" ("type") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_legal_doc_type_status" ON "content_legal_document" ("type", "status") `,
    );
    await queryRunner.query(
      `CREATE TABLE "content_hero_banner" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "image_asset_id" uuid NOT NULL, "link" character varying(2048), "position" smallint NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "chk_content_hero_banner_position" CHECK ("position" BETWEEN 1 AND 3), CONSTRAINT "PK_62f577733cdc390f0efb9a2f55c" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_hero_banner_deleted_at" ON "content_hero_banner" ("deleted_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_hero_banner_public_lookup" ON "content_hero_banner" ("is_active", "position") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_hero_banner_active_position" ON "content_hero_banner" ("position") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_hero_banner_image_asset_id" ON "content_hero_banner" ("image_asset_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "content_footer_config" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "singleton_key" smallint NOT NULL DEFAULT '1', "address" character varying(500), "email" character varying(254), "phone" character varying(40), "facebook_url" character varying(2048), "instagram_url" character varying(2048), "tiktok_url" character varying(2048), "x_url" character varying(2048), "description" character varying(1000), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_footer_singleton" CHECK ("singleton_key" = 1), CONSTRAINT "PK_612cced841ea9b566b808da30d1" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_footer_singleton" ON "content_footer_config" ("singleton_key") `,
    );
    await queryRunner.query(
      `CREATE TABLE "content_about_us_block" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "page_id" uuid NOT NULL, "type" character varying(20) NOT NULL, "draft_text" text, "draft_image_asset_id" uuid, "published_text" text, "published_image_asset_id" uuid, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_about_us_block_type" CHECK ("type" IN ('HISTORY', 'MISSION', 'VISION')), CONSTRAINT "PK_2ae29f529d5b9d4507c8355d7ce" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_about_us_block_published_image" ON "content_about_us_block" ("published_image_asset_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_about_us_block_draft_image" ON "content_about_us_block" ("draft_image_asset_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_about_us_block_page_id" ON "content_about_us_block" ("page_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_about_us_block_page_type" ON "content_about_us_block" ("page_id", "type") `,
    );
    await queryRunner.query(
      `CREATE TABLE "content_about_us_page" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "singleton_key" smallint NOT NULL DEFAULT '1', "status" character varying(20) NOT NULL DEFAULT 'DRAFT', "published_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_about_us_page_status" CHECK ("status" IN ('DRAFT', 'PUBLISHED')), CONSTRAINT "chk_about_us_singleton" CHECK ("singleton_key" = 1), CONSTRAINT "PK_fbb6b2fa58f5da8d73017279d67" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_about_us_singleton" ON "content_about_us_page" ("singleton_key") `,
    );
    await queryRunner.query(
      `CREATE TABLE "role_permissions" ("permission_id" uuid NOT NULL, "role_id" uuid NOT NULL, CONSTRAINT "PK_25d24010f53bb80b78e412c9656" PRIMARY KEY ("permission_id", "role_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_17022daf3f885f7d35423e9971" ON "role_permissions" ("permission_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_178199805b901ccd220ab7740e" ON "role_permissions" ("role_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "user_roles" ("user_id" uuid NOT NULL, "role_id" uuid NOT NULL, CONSTRAINT "PK_23ed6f04fe43066df08379fd034" PRIMARY KEY ("user_id", "role_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_87b8888186ca9769c960e92687" ON "user_roles" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b23c65e50a758245a33ee35fda" ON "user_roles" ("role_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "reference" character varying(20)`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "purchase_date" date`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "brand" character varying(100)`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "category_id" integer`,
    );
    await queryRunner.query(`
          DO $$
          DECLARE v_existing_labels text[];
          BEGIN
            IF to_regtype('public.product_gender_enum') IS NULL THEN
              CREATE TYPE "public"."product_gender_enum" AS ENUM('FEMALE', 'MALE', 'UNISEX');
            ELSE
              SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
                INTO v_existing_labels
              FROM pg_enum e
              WHERE e.enumtypid = to_regtype('public.product_gender_enum')::oid;
              IF v_existing_labels IS NULL OR NOT (
                v_existing_labels @> ARRAY['FEMALE', 'MALE', 'UNISEX']::text[]
              ) THEN
                RAISE EXCEPTION 'El tipo public.product_gender_enum existe pero sus valores no coinciden con el esquema inicial';
              END IF;
            END IF;
          END $$;
        `);
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "gender" "public"."product_gender_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "product_name" character varying(200) NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "total_amount" numeric(12,2) NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "total_quantity" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "invoice_url" character varying(500)`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "inventory_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "created_by" uuid NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "deleted_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "type" character varying(20) NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "status" character varying(20) NOT NULL DEFAULT 'COMPLETED'`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "created_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "updated_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_e37cfe037f4a370e4494b0eae3" ON "supplier_purchases" ("reference") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_43f20df28ee6de4d544a9b3972" ON "supplier_purchases" ("category_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "districts" ADD CONSTRAINT "FK_8ae9b6a1bdcc11025f6cfdb8fff" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ecommerce_customer_addresses" ADD CONSTRAINT "FK_68aa4f1dc5cfc196fb9b8cfdf1d" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ecommerce_customer_addresses" ADD CONSTRAINT "FK_1a9e302935108a99939dc051a58" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ecommerce_customer_addresses" ADD CONSTRAINT "FK_70cd102483ec3fc7030cada2306" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ecommerce_auth_sessions" ADD CONSTRAINT "FK_1c406e5b4b9f5eae3cba325a90d" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD CONSTRAINT "FK_839283a834244be65640b1e65e3" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchase_items" ADD CONSTRAINT "FK_6c99b78100e3d0b47a64aae7ca0" FOREIGN KEY ("purchase_id") REFERENCES "supplier_purchases"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_status_history" ADD CONSTRAINT "FK_5b3437860a4a85266ee81df095e" FOREIGN KEY ("purchase_id") REFERENCES "supplier_purchases"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD CONSTRAINT "FK_e6b43e8b9b8a6ecf77f34bf86a4" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_details" ADD CONSTRAINT "FK_b6dfdb4875a0860ba9f89bb2e93" FOREIGN KEY ("inventory_id") REFERENCES "inventories"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_details" ADD CONSTRAINT "FK_f11f9f675827128cf1d7418bc53" FOREIGN KEY ("purchase_item_id") REFERENCES "supplier_purchase_items"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventories" ADD CONSTRAINT "FK_3bed26289926c1ad4a08d4c7285" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventories" ADD CONSTRAINT "FK_85e09f62b3421df796c3eb3f687" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventories" ADD CONSTRAINT "FK_5f8ef4645f837ca835e90d78c5c" FOREIGN KEY ("purchase_id") REFERENCES "supplier_purchases"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventories" ADD CONSTRAINT "FK_92fc0c77bab4a656b9619322c62" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_images" ADD CONSTRAINT "FK_4f166bb8c2bfcef2498d97b4068" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_tags" ADD CONSTRAINT "FK_5b0c6fc53c574299ecc7f9ee22e" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_variant_configs" ADD CONSTRAINT "FK_4c5d421775cd5ec71a0991c6005" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_variant_configs" ADD CONSTRAINT "FK_db281faece8d98fdae77d01a0ce" FOREIGN KEY ("inventory_detail_id") REFERENCES "inventory_details"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" ADD CONSTRAINT "FK_834b52ac77bc55fc5d0eb014ae2" FOREIGN KEY ("inventory_id") REFERENCES "inventories"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" ADD CONSTRAINT "FK_c1af9b47239151e255f62e03247" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" ADD CONSTRAINT "FK_4b9f1600a4f721ac017eefb03ee" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_favorites" ADD CONSTRAINT "FK_fa94bafef2ee34b2bb4660562a4" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_favorites" ADD CONSTRAINT "FK_5492b3e3b8e333fbfab8e0c7180" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "FK_f1d359a55923bb45b057fbdab0d" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "FK_cdb99c05982d5191ac8465ac010" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches" ADD CONSTRAINT "FK_bc519a7d49eb55482272f4584a5" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches" ADD CONSTRAINT "FK_b5775a1b5284814e6874a8124db" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_deliveries" ADD CONSTRAINT "FK_cdaeaafd545a83793ca571d3c89" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_deliveries" ADD CONSTRAINT "FK_94cf945317a07ebc61a934fd504" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_status_history" ADD CONSTRAINT "FK_1ca7d5228cf9dc589b60243933c" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_status_history" ADD CONSTRAINT "FK_078644fd27c969e266344e972d6" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "FK_b2f7b823a21562eeca20e72b006" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "FK_772d0ce0473ac2ccfa26060dbe9" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "FK_2f916ebd21611fb8a6911ade4d6" FOREIGN KEY ("guest_customer_id") REFERENCES "guest_customers"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cart_items" ADD CONSTRAINT "FK_6385a745d9e12a89b859bb25623" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cart_items" ADD CONSTRAINT "FK_30e89257a105eab7648a35c7fce" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cart_items" ADD CONSTRAINT "FK_ede780fc2b865d1d1323e598038" FOREIGN KEY ("variant_id") REFERENCES "product_variant_configs"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "carts" ADD CONSTRAINT "FK_5a9dade7a4baafc128f8e0d8041" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "FK_52ac39dd8a28730c63aeb428c9c" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "refresh_tokens" ADD CONSTRAINT "FK_3ddc983c5f7bcf132fd8732c3f4" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_addresses" ADD CONSTRAINT "FK_f797f63705aebf86e6ad36f57d0" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "notifications" ADD CONSTRAINT "FK_9a8a82462cab47c73d25f49261f" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_notifications" ADD CONSTRAINT "FK_f1554a91aa1dae3c4a4159baf23" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_notifications" ADD CONSTRAINT "FK_083e2940a11e97d7a34a900a0b1" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_notifications" ADD CONSTRAINT "FK_cc3a58278d2740a34ff1f60bdb2" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_reservations" ADD CONSTRAINT "FK_133111c3075072ba9590e4d273e" FOREIGN KEY ("inventory_id") REFERENCES "inventories"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" ADD CONSTRAINT "FK_5c3bec1682252c36fa161587738" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" ADD CONSTRAINT "FK_4a137ccc372acb73821c4dd3991" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" ADD CONSTRAINT "FK_d4af19c30333db94b91e7f96722" FOREIGN KEY ("inventory_detail_id") REFERENCES "inventory_details"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_service" ADD CONSTRAINT "FK_b35a6e26e99787a10fe8378c62d" FOREIGN KEY ("image_asset_id") REFERENCES "content_media_asset"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_logo_config" ADD CONSTRAINT "FK_0df02b1a532991f5bcc40543d5d" FOREIGN KEY ("image_asset_id") REFERENCES "content_media_asset"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_hero_banner" ADD CONSTRAINT "FK_084ff7d4ce4bbbeaa5829927355" FOREIGN KEY ("image_asset_id") REFERENCES "content_media_asset"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_about_us_block" ADD CONSTRAINT "FK_5a2f1d510b65442288c7d4f749d" FOREIGN KEY ("page_id") REFERENCES "content_about_us_page"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_about_us_block" ADD CONSTRAINT "FK_3e95596d7a8234cb74cff9735f6" FOREIGN KEY ("draft_image_asset_id") REFERENCES "content_media_asset"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_about_us_block" ADD CONSTRAINT "FK_3629da22cf88ef87457dd9184a4" FOREIGN KEY ("published_image_asset_id") REFERENCES "content_media_asset"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "role_permissions" ADD CONSTRAINT "FK_17022daf3f885f7d35423e9971e" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "role_permissions" ADD CONSTRAINT "FK_178199805b901ccd220ab7740ec" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_roles" ADD CONSTRAINT "FK_87b8888186ca9769c960e926870" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_roles" ADD CONSTRAINT "FK_b23c65e50a758245a33ee35fda1" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_roles" DROP CONSTRAINT "FK_b23c65e50a758245a33ee35fda1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_roles" DROP CONSTRAINT "FK_87b8888186ca9769c960e926870"`,
    );
    await queryRunner.query(
      `ALTER TABLE "role_permissions" DROP CONSTRAINT "FK_178199805b901ccd220ab7740ec"`,
    );
    await queryRunner.query(
      `ALTER TABLE "role_permissions" DROP CONSTRAINT "FK_17022daf3f885f7d35423e9971e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_about_us_block" DROP CONSTRAINT "FK_3629da22cf88ef87457dd9184a4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_about_us_block" DROP CONSTRAINT "FK_3e95596d7a8234cb74cff9735f6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_about_us_block" DROP CONSTRAINT "FK_5a2f1d510b65442288c7d4f749d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_hero_banner" DROP CONSTRAINT "FK_084ff7d4ce4bbbeaa5829927355"`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_logo_config" DROP CONSTRAINT "FK_0df02b1a532991f5bcc40543d5d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_service" DROP CONSTRAINT "FK_b35a6e26e99787a10fe8378c62d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP CONSTRAINT "FK_d4af19c30333db94b91e7f96722"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP CONSTRAINT "FK_4a137ccc372acb73821c4dd3991"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP CONSTRAINT "FK_5c3bec1682252c36fa161587738"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_reservations" DROP CONSTRAINT "FK_133111c3075072ba9590e4d273e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_notifications" DROP CONSTRAINT "FK_cc3a58278d2740a34ff1f60bdb2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_notifications" DROP CONSTRAINT "FK_083e2940a11e97d7a34a900a0b1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_notifications" DROP CONSTRAINT "FK_f1554a91aa1dae3c4a4159baf23"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notifications" DROP CONSTRAINT "FK_9a8a82462cab47c73d25f49261f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_addresses" DROP CONSTRAINT "FK_f797f63705aebf86e6ad36f57d0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "refresh_tokens" DROP CONSTRAINT "FK_3ddc983c5f7bcf132fd8732c3f4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "password_reset_tokens" DROP CONSTRAINT "FK_52ac39dd8a28730c63aeb428c9c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "carts" DROP CONSTRAINT "FK_5a9dade7a4baafc128f8e0d8041"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cart_items" DROP CONSTRAINT "FK_ede780fc2b865d1d1323e598038"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cart_items" DROP CONSTRAINT "FK_30e89257a105eab7648a35c7fce"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cart_items" DROP CONSTRAINT "FK_6385a745d9e12a89b859bb25623"`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" DROP CONSTRAINT "FK_2f916ebd21611fb8a6911ade4d6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" DROP CONSTRAINT "FK_772d0ce0473ac2ccfa26060dbe9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP CONSTRAINT "FK_b2f7b823a21562eeca20e72b006"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_status_history" DROP CONSTRAINT "FK_078644fd27c969e266344e972d6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_status_history" DROP CONSTRAINT "FK_1ca7d5228cf9dc589b60243933c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_deliveries" DROP CONSTRAINT "FK_94cf945317a07ebc61a934fd504"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_deliveries" DROP CONSTRAINT "FK_cdaeaafd545a83793ca571d3c89"`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches" DROP CONSTRAINT "FK_b5775a1b5284814e6874a8124db"`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches" DROP CONSTRAINT "FK_bc519a7d49eb55482272f4584a5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP CONSTRAINT "FK_cdb99c05982d5191ac8465ac010"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP CONSTRAINT "FK_f1d359a55923bb45b057fbdab0d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_favorites" DROP CONSTRAINT "FK_5492b3e3b8e333fbfab8e0c7180"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_favorites" DROP CONSTRAINT "FK_fa94bafef2ee34b2bb4660562a4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" DROP CONSTRAINT "FK_4b9f1600a4f721ac017eefb03ee"`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" DROP CONSTRAINT "FK_c1af9b47239151e255f62e03247"`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" DROP CONSTRAINT "FK_834b52ac77bc55fc5d0eb014ae2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_variant_configs" DROP CONSTRAINT "FK_db281faece8d98fdae77d01a0ce"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_variant_configs" DROP CONSTRAINT "FK_4c5d421775cd5ec71a0991c6005"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_tags" DROP CONSTRAINT "FK_5b0c6fc53c574299ecc7f9ee22e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_images" DROP CONSTRAINT "FK_4f166bb8c2bfcef2498d97b4068"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventories" DROP CONSTRAINT "FK_92fc0c77bab4a656b9619322c62"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventories" DROP CONSTRAINT "FK_5f8ef4645f837ca835e90d78c5c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventories" DROP CONSTRAINT "FK_85e09f62b3421df796c3eb3f687"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventories" DROP CONSTRAINT "FK_3bed26289926c1ad4a08d4c7285"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_details" DROP CONSTRAINT "FK_f11f9f675827128cf1d7418bc53"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_details" DROP CONSTRAINT "FK_b6dfdb4875a0860ba9f89bb2e93"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP CONSTRAINT "FK_e6b43e8b9b8a6ecf77f34bf86a4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_status_history" DROP CONSTRAINT "FK_5b3437860a4a85266ee81df095e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchase_items" DROP CONSTRAINT "FK_6c99b78100e3d0b47a64aae7ca0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP CONSTRAINT "FK_839283a834244be65640b1e65e3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ecommerce_auth_sessions" DROP CONSTRAINT "FK_1c406e5b4b9f5eae3cba325a90d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ecommerce_customer_addresses" DROP CONSTRAINT "FK_70cd102483ec3fc7030cada2306"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ecommerce_customer_addresses" DROP CONSTRAINT "FK_1a9e302935108a99939dc051a58"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ecommerce_customer_addresses" DROP CONSTRAINT "FK_68aa4f1dc5cfc196fb9b8cfdf1d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "districts" DROP CONSTRAINT "FK_8ae9b6a1bdcc11025f6cfdb8fff"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_43f20df28ee6de4d544a9b3972"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e37cfe037f4a370e4494b0eae3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "updated_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "updated_at" TIMESTAMP NOT NULL DEFAULT now()`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "created_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "created_at" TIMESTAMP NOT NULL DEFAULT now()`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "status" character varying(50) NOT NULL DEFAULT 'PENDIENTE'`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" ADD "type" character varying(50) NOT NULL DEFAULT 'PENDIENTE'`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "deleted_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "created_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "inventory_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "invoice_url"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "total_quantity"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "total_amount"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "product_name"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "gender"`,
    );
    await queryRunner.query(`DROP TYPE "public"."product_gender_enum"`);
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "category_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "brand"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "purchase_date"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_purchases" DROP COLUMN "reference"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_b23c65e50a758245a33ee35fda"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_87b8888186ca9769c960e92687"`,
    );
    await queryRunner.query(`DROP TABLE "user_roles"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_178199805b901ccd220ab7740e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_17022daf3f885f7d35423e9971"`,
    );
    await queryRunner.query(`DROP TABLE "role_permissions"`);
    await queryRunner.query(`DROP INDEX "public"."uq_about_us_singleton"`);
    await queryRunner.query(`DROP TABLE "content_about_us_page"`);
    await queryRunner.query(
      `DROP INDEX "public"."uq_about_us_block_page_type"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_about_us_block_page_id"`);
    await queryRunner.query(
      `DROP INDEX "public"."idx_about_us_block_draft_image"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_about_us_block_published_image"`,
    );
    await queryRunner.query(`DROP TABLE "content_about_us_block"`);
    await queryRunner.query(`DROP INDEX "public"."uq_footer_singleton"`);
    await queryRunner.query(`DROP TABLE "content_footer_config"`);
    await queryRunner.query(
      `DROP INDEX "public"."idx_hero_banner_image_asset_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."uq_hero_banner_active_position"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_hero_banner_public_lookup"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_hero_banner_deleted_at"`);
    await queryRunner.query(`DROP TABLE "content_hero_banner"`);
    await queryRunner.query(`DROP INDEX "public"."idx_legal_doc_type_status"`);
    await queryRunner.query(
      `DROP INDEX "public"."uq_content_legal_document_type"`,
    );
    await queryRunner.query(`DROP TABLE "content_legal_document"`);
    await queryRunner.query(`DROP INDEX "public"."uq_logo_singleton"`);
    await queryRunner.query(`DROP INDEX "public"."idx_logo_image_asset_id"`);
    await queryRunner.query(`DROP TABLE "content_logo_config"`);
    await queryRunner.query(
      `DROP INDEX "public"."uq_content_service_position"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_content_service_status_pos"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_content_service_deleted_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_content_service_image_asset_id"`,
    );
    await queryRunner.query(`DROP TABLE "content_service"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_content_media_asset_checksum_sha256"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_content_media_asset_mime_type"`,
    );
    await queryRunner.query(`DROP TABLE "content_media_asset"`);
    await queryRunner.query(`DROP TABLE "inventory_movements"`);
    await queryRunner.query(
      `DROP TYPE "public"."inventory_movement_channel_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."inventory_movements_type_enum"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_48572f0cf85c7c6625299e49f3"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_4fce449d8632c522204f5203d5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_02ad1b333b3e81ca6ea91345fa"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_133111c3075072ba9590e4d273"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d85e1601a356116065b4228e49"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f18e859e07c6a1a4f335088649"`,
    );
    await queryRunner.query(`DROP TABLE "inventory_reservations"`);
    await queryRunner.query(
      `DROP TYPE "public"."inventory_reservations_status_enum"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_customer_notifications_customer_created"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_customer_notifications_customer_type_created"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_customer_notifications_customer_is_read"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_customer_notifications_order_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_customer_notifications_product_id"`,
    );
    await queryRunner.query(`DROP TABLE "customer_notifications"`);
    await queryRunner.query(
      `DROP TYPE "public"."customer_notifications_type_enum"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_notifications_user_created"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_notifications_user_read_created"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_notifications_module"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_notifications_priority"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_notifications_status"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_notifications_reference"`,
    );
    await queryRunner.query(`DROP TABLE "notifications"`);
    await queryRunner.query(`DROP TYPE "public"."notification_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."notification_priority_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_55c540e6e831eaa1aa7431ece7"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f2363bb9bebdfbee8425e6a5f4"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_b1c68d9ff758899778ac16710f"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1b6c980e2c32eceac23a9d11f9"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_cba3b1d52305bfb1e558487a8b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5af0e4adba5df53e35130e0632"`,
    );
    await queryRunner.query(`DROP TABLE "checkout_idempotencies"`);
    await queryRunner.query(
      `DROP TYPE "public"."checkout_idempotencies_status_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."checkout_idempotencies_source_enum"`,
    );
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TABLE "customer_addresses"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_b85ba602ae65eb5813f09e3cec"`,
    );
    await queryRunner.query(`DROP TABLE "refresh_tokens"`);
    await queryRunner.query(`DROP TABLE "password_reset_tokens"`);
    await queryRunner.query(`DROP TABLE "roles"`);
    await queryRunner.query(`DROP TABLE "permissions"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_43c12e63de56cae6991c9c59ab"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2ac9384d46d2c642a3855a7ea2"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ea2ae6e854bc35334e864f4dad"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5a9dade7a4baafc128f8e0d804"`,
    );
    await queryRunner.query(`DROP TABLE "carts"`);
    await queryRunner.query(`DROP TYPE "public"."carts_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ede780fc2b865d1d1323e59803"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_30e89257a105eab7648a35c7fc"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6385a745d9e12a89b859bb2562"`,
    );
    await queryRunner.query(`DROP TABLE "cart_items"`);
    await queryRunner.query(`DROP TABLE "customers"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_orders_customer_created_at"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_orders_order_number"`);
    await queryRunner.query(`DROP TABLE "orders"`);
    await queryRunner.query(`DROP TYPE "public"."orders_delivery_method_enum"`);
    await queryRunner.query(`DROP TYPE "public"."orders_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_b2f7b823a21562eeca20e72b00"`,
    );
    await queryRunner.query(`DROP TABLE "payments"`);
    await queryRunner.query(`DROP TYPE "public"."payments_status_enum"`);
    await queryRunner.query(
      `DROP TYPE "public"."payments_payment_method_enum"`,
    );
    await queryRunner.query(`DROP TABLE "order_status_history"`);
    await queryRunner.query(`DROP TABLE "guest_customers"`);
    await queryRunner.query(`DROP TABLE "order_deliveries"`);
    await queryRunner.query(
      `DROP TYPE "public"."order_deliveries_delivery_type_enum"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_b5775a1b5284814e6874a8124d"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_bc519a7d49eb55482272f4584a"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3b66be0fa37c3f4e1c3856b7be"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_eb489272bc0a68c44695e24ff5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9c06cbb83feb2f0be6263bd47e"`,
    );
    await queryRunner.query(`DROP TABLE "branches"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_order_items_order_id"`);
    await queryRunner.query(`DROP TABLE "order_items"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_customer_favorite_customer_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_customer_favorite_product_id"`,
    );
    await queryRunner.query(`DROP TABLE "customer_favorites"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1846199852a695713b1f8f5e9a"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_8ac043ccf58c995ad2dda67ece"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_166502bbaa3dfc7a5a7ac62c64"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_995d8194c43edfc98838cabc5a"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_0166bf08eec9642fecc5da3c9d"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_89e3b22b462d6443591a1ced4b"`,
    );
    await queryRunner.query(`DROP TABLE "products"`);
    await queryRunner.query(`DROP TYPE "public"."products_status_enum"`);
    await queryRunner.query(`DROP TABLE "product_variant_configs"`);
    await queryRunner.query(`DROP TABLE "product_tags"`);
    await queryRunner.query(`DROP TABLE "product_images"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_fec544b61606dfdf6e6a3fbac8"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_85e09f62b3421df796c3eb3f68"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3bed26289926c1ad4a08d4c728"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_efd425ab4b2785296c01ac6780"`,
    );
    await queryRunner.query(`DROP TABLE "inventories"`);
    await queryRunner.query(`DROP TYPE "public"."inventories_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."inventory_gender_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_634d300a22785103ea37759377"`,
    );
    await queryRunner.query(`DROP TABLE "inventory_details"`);
    await queryRunner.query(`DROP TABLE "purchase_status_history"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_7bb0dbf021a8e44bf92569723b"`,
    );
    await queryRunner.query(`DROP TABLE "supplier_purchase_items"`);
    await queryRunner.query(`DROP TABLE "categories"`);
    await queryRunner.query(`DROP TABLE "suppliers"`);
    await queryRunner.query(`DROP TABLE "supplier_purchases"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1c406e5b4b9f5eae3cba325a90"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_fbe9f6268954acc8b6c3dcf0b5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_dc667fc624d05072ff8a2fe6ad"`,
    );
    await queryRunner.query(`DROP TABLE "ecommerce_auth_sessions"`);
    await queryRunner.query(`DROP TABLE "ecommerce_customer_addresses"`);
    await queryRunner.query(`DROP TABLE "departments"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_8ae9b6a1bdcc11025f6cfdb8ff"`,
    );
    await queryRunner.query(`DROP TABLE "districts"`);
  }
}
