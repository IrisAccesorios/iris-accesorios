import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePosSalesAndDetailsTables1790874000014 implements MigrationInterface {
  name = 'CreatePosSalesAndDetailsTables1790874000014';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "pos_item_type_enum" AS ENUM('PRODUCT', 'SERVICE');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        CREATE TYPE "pos_tax_classification_enum" AS ENUM('TAXABLE', 'EXEMPT', 'NON_SUBJECT');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        CREATE TYPE "pos_payment_method_enum" AS ENUM('CASH', 'CARD', 'TRANSFER');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "sales" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "sale_number" character varying(50) NOT NULL,
        "branch_id" uuid,
        "customer_id" uuid,
        "payment_method" character varying(20) NOT NULL DEFAULT 'CASH',
        "dte_type" character varying(2) NOT NULL DEFAULT '01',
        "amount_received" numeric(10,2),
        "change_amount" numeric(10,2) NOT NULL DEFAULT 0,
        "subtotal_amount" numeric(10,2) NOT NULL DEFAULT 0,
        "discount_percentage" numeric(5,2) NOT NULL DEFAULT 0,
        "discount_amount" numeric(10,2) NOT NULL DEFAULT 0,
        "taxable_base" numeric(10,2) NOT NULL DEFAULT 0,
        "tax_included" numeric(10,2) NOT NULL DEFAULT 0,
        "exempt_amount" numeric(10,2) NOT NULL DEFAULT 0,
        "non_subject_amount" numeric(10,2) NOT NULL DEFAULT 0,
        "total_amount" numeric(10,2) NOT NULL,
        "status" character varying(30) NOT NULL DEFAULT 'COMPLETED',
        "created_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_sales" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_sales_sale_number" UNIQUE ("sale_number"),
        CONSTRAINT "FK_sales_customer" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "sale_details" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "sale_id" uuid NOT NULL,
        "item_type" "pos_item_type_enum" NOT NULL DEFAULT 'PRODUCT',
        "product_id" uuid,
        "variant_id" uuid,
        "service_id" uuid,
        "item_name" character varying(200) NOT NULL,
        "sku" character varying(100),
        "unit_price" numeric(10,2) NOT NULL,
        "quantity" integer NOT NULL,
        "original_subtotal" numeric(10,2) NOT NULL DEFAULT 0,
        "discount_amount" numeric(10,2) NOT NULL DEFAULT 0,
        "subtotal" numeric(10,2) NOT NULL,
        "tax_classification" "pos_tax_classification_enum" NOT NULL DEFAULT 'TAXABLE',
        "taxable_base" numeric(10,2) NOT NULL DEFAULT 0,
        "tax_included" numeric(10,2) NOT NULL DEFAULT 0,
        "notes" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_sale_details" PRIMARY KEY ("id"),
        CONSTRAINT "FK_sale_details_sale" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_sale_details_service" FOREIGN KEY ("service_id") REFERENCES "pos_services"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_sale_details_product" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "sale_payments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "sale_id" uuid NOT NULL,
        "payment_method" "pos_payment_method_enum" NOT NULL,
        "amount" numeric(10,2) NOT NULL,
        "amount_received" numeric(10,2),
        "change_amount" numeric(10,2) NOT NULL DEFAULT 0,
        "reference_number" character varying(100),
        "card_last_four" character varying(4),
        "card_brand" character varying(50),
        "auth_code" character varying(50),
        "status" character varying(30) NOT NULL DEFAULT 'COMPLETED',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_sale_payments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_sale_payments_sale" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE CASCADE
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_sales_sale_number" ON "sales" ("sale_number");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_sales_created_at" ON "sales" ("created_at");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_sale_details_sale_id" ON "sale_details" ("sale_id");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_sale_details_item_type" ON "sale_details" ("item_type");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_sale_details_item_type";
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_sale_details_sale_id";
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_sales_created_at";
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_sales_sale_number";
    `);

    await queryRunner.query(`
      DROP TABLE IF EXISTS "sale_payments" CASCADE;
    `);

    await queryRunner.query(`
      DROP TABLE IF EXISTS "sale_details" CASCADE;
    `);

    await queryRunner.query(`
      DROP TABLE IF EXISTS "sales" CASCADE;
    `);

    await queryRunner.query(`
      DROP TYPE IF EXISTS "pos_payment_method_enum";
    `);

    await queryRunner.query(`
      DROP TYPE IF EXISTS "pos_tax_classification_enum";
    `);

    await queryRunner.query(`
      DROP TYPE IF EXISTS "pos_item_type_enum";
    `);
  }
}
