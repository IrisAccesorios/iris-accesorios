import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Crea la tabla transaccional `payment_attempts` (relación N:1 hacia `payments`),
 * preservando intacta la relación 1:1 `Order -> Payment`.
 *
 * Garantías estructurales en PostgreSQL:
 * - Un único intento cobrable abierto (`CREATING`, `ACTIVE`, `UNKNOWN`) por `payment_id`.
 * - Unicidad global de `merchant_reference` (`identificadorEnlaceComercio`).
 * - Unicidad parcial de `(provider, transaction_id)` y `(provider, environment, external_link_id)`.
 * - Índices parciales para expiración y conciliación por lotes (`BE-WOMPI-27`).
 */
export class CreatePaymentAttemptsTable1795900001000
  implements MigrationInterface
{
  name = 'CreatePaymentAttemptsTable1795900001000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regtype('public.payment_provider_enum') IS NULL THEN
          CREATE TYPE "public"."payment_provider_enum" AS ENUM('WOMPI');
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regtype('public.payment_attempt_environment_enum') IS NULL THEN
          CREATE TYPE "public"."payment_attempt_environment_enum" AS ENUM('test', 'production');
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regtype('public.payment_attempt_status_enum') IS NULL THEN
          CREATE TYPE "public"."payment_attempt_status_enum" AS ENUM(
            'CREATING',
            'ACTIVE',
            'UNKNOWN',
            'APPROVED',
            'FAILED',
            'EXPIRED',
            'DISABLED'
          );
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "public"."payment_attempts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "payment_id" uuid NOT NULL,
        "provider" "public"."payment_provider_enum" NOT NULL DEFAULT 'WOMPI',
        "attempt_number" integer NOT NULL,
        "merchant_reference" character varying(100) NOT NULL,
        "external_link_id" character varying(100),
        "payment_url" character varying(1000),
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "environment" "public"."payment_attempt_environment_enum" NOT NULL,
        "status" "public"."payment_attempt_status_enum" NOT NULL DEFAULT 'CREATING',
        "transaction_id" character varying(255),
        "authorization_code" character varying(120),
        "confirmed_at" TIMESTAMP WITH TIME ZONE,
        "next_reconcile_at" TIMESTAMP WITH TIME ZONE,
        "reconcile_attempts" integer NOT NULL DEFAULT 0,
        "failure_reason" character varying(500),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payment_attempts" PRIMARY KEY ("id"),
        CONSTRAINT "FK_payment_attempts_payment_id" FOREIGN KEY ("payment_id")
          REFERENCES "public"."payments"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "CHK_payment_attempts_attempt_number_positive" CHECK ("attempt_number" >= 1),
        CONSTRAINT "CHK_payment_attempts_reconcile_attempts_non_negative" CHECK ("reconcile_attempts" >= 0),
        CONSTRAINT "CHK_payment_attempts_transaction_id_non_blank" CHECK (
          "transaction_id" IS NULL OR char_length(btrim("transaction_id")) > 0
        ),
        CONSTRAINT "CHK_payment_attempts_external_link_id_non_blank" CHECK (
          "external_link_id" IS NULL OR char_length(btrim("external_link_id")) > 0
        )
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_payment_attempts_merchant_reference"
      ON "public"."payment_attempts" ("merchant_reference")
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_payment_attempts_payment_attempt_number"
      ON "public"."payment_attempts" ("payment_id", "attempt_number")
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_payment_attempts_provider_env_external_link"
      ON "public"."payment_attempts" ("provider", "environment", "external_link_id")
      WHERE "external_link_id" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_payment_attempts_provider_transaction"
      ON "public"."payment_attempts" ("provider", "transaction_id")
      WHERE "transaction_id" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_payment_attempts_single_chargeable_per_payment"
      ON "public"."payment_attempts" ("payment_id")
      WHERE "status" IN ('CREATING', 'ACTIVE', 'UNKNOWN')
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_attempts_status_expires_at"
      ON "public"."payment_attempts" ("status", "expires_at")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_attempts_status_next_reconcile"
      ON "public"."payment_attempts" ("status", "next_reconcile_at")
      WHERE "status" IN ('CREATING', 'ACTIVE', 'UNKNOWN')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_attempts_status_next_reconcile"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_attempts_status_expires_at"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_payment_attempts_single_chargeable_per_payment"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_payment_attempts_provider_transaction"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_payment_attempts_provider_env_external_link"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_payment_attempts_payment_attempt_number"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_payment_attempts_merchant_reference"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "public"."payment_attempts"`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."payment_attempt_status_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."payment_attempt_environment_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."payment_provider_enum"`,
    );
  }
}
