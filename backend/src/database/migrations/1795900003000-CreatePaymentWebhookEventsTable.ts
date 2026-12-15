import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Crea la tabla durable `payment_webhook_events` para recepción idempotente,
 * sanitizada y auditada de webhooks Wompi SV antes de responder 2xx.
 *
 * Incluye índices de auditoría (`transaction_id`, `merchant_reference`, `order_id`,
 * `payment_id`, `correlation_id`) e índices parciales para polling concurrente con
 * `FOR UPDATE SKIP LOCKED` y recuperación de leases vencidos.
 */
export class CreatePaymentWebhookEventsTable1795900003000
  implements MigrationInterface
{
  name = 'CreatePaymentWebhookEventsTable1795900003000';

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
        IF to_regtype('public.payment_webhook_events_status_enum') IS NULL THEN
          CREATE TYPE "public"."payment_webhook_events_status_enum" AS ENUM(
            'RECEIVED',
            'PROCESSING',
            'PROCESSED',
            'RETRYABLE'
          );
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "public"."payment_webhook_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "provider" "public"."payment_provider_enum" NOT NULL DEFAULT 'WOMPI',
        "deduplication_key" character varying(128) NOT NULL,
        "status" "public"."payment_webhook_events_status_enum" NOT NULL DEFAULT 'RECEIVED',
        "sanitized_payload" jsonb NOT NULL,
        "transaction_id" character varying(255),
        "merchant_reference" character varying(100),
        "external_link_id" character varying(100),
        "order_id" uuid,
        "payment_id" uuid,
        "payment_attempt_id" uuid,
        "correlation_id" character varying(100),
        "attempt_count" integer NOT NULL DEFAULT 0,
        "received_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "next_attempt_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "lease_owner" character varying(120),
        "lease_expires_at" TIMESTAMP WITH TIME ZONE,
        "processed_at" TIMESTAMP WITH TIME ZONE,
        "last_error" character varying(500),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payment_webhook_events" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_payment_webhook_events_attempt_count_non_negative" CHECK ("attempt_count" >= 0),
        CONSTRAINT "CHK_payment_webhook_events_dedup_key_non_blank" CHECK (
          char_length(btrim("deduplication_key")) > 0
        )
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_payment_webhook_events_provider_dedup_key"
      ON "public"."payment_webhook_events" ("provider", "deduplication_key")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_webhook_events_transaction_id"
      ON "public"."payment_webhook_events" ("transaction_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_webhook_events_merchant_reference"
      ON "public"."payment_webhook_events" ("merchant_reference")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_webhook_events_order_id"
      ON "public"."payment_webhook_events" ("order_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_webhook_events_payment_id"
      ON "public"."payment_webhook_events" ("payment_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_webhook_events_correlation_id"
      ON "public"."payment_webhook_events" ("correlation_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_webhook_events_poll_due"
      ON "public"."payment_webhook_events" ("status", "next_attempt_at")
      WHERE "status" IN ('RECEIVED', 'RETRYABLE')
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_webhook_events_stale_lease"
      ON "public"."payment_webhook_events" ("lease_expires_at")
      WHERE "status" = 'PROCESSING'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_webhook_events_stale_lease"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_webhook_events_poll_due"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_webhook_events_correlation_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_webhook_events_payment_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_webhook_events_order_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_webhook_events_merchant_reference"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_webhook_events_transaction_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_payment_webhook_events_provider_dedup_key"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "public"."payment_webhook_events"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."payment_webhook_events_status_enum"`,
    );
  }
}
