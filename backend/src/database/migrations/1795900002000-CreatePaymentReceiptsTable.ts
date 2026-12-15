import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Crea la tabla `payment_receipts` para persistir metadatos y trazabilidad
 * inmutable de comprobantes bancarios Wompi, manteniendo el archivo binario
 * original en almacenamiento privado S3 (Neon Storage).
 *
 * Garantías estructurales en PostgreSQL:
 * - Unicidad por proveedor y transacción (`UQ_payment_receipts_provider_transaction`).
 * - Protección contra borrado accidental (`ON DELETE RESTRICT` hacia `payments`,
 *   `orders` y `payment_attempts`).
 * - Invariante `READY` en base de datos (`CHK_payment_receipts_ready_requires_file`).
 * - Índice parcial `IDX_payment_receipts_pending_recovery` para cola de recuperación.
 */
export class CreatePaymentReceiptsTable1795900002000
  implements MigrationInterface
{
  name = 'CreatePaymentReceiptsTable1795900002000';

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
        IF to_regtype('public.payment_receipts_status_enum') IS NULL THEN
          CREATE TYPE "public"."payment_receipts_status_enum" AS ENUM(
            'PENDING',
            'READY',
            'FAILED'
          );
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "public"."payment_receipts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "payment_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "payment_attempt_id" uuid,
        "provider" "public"."payment_provider_enum" NOT NULL DEFAULT 'WOMPI',
        "transaction_id" character varying(255) NOT NULL,
        "amount" numeric(12,2) NOT NULL,
        "currency" character varying(10) NOT NULL DEFAULT 'USD',
        "authorization_code" character varying(120),
        "issued_at" TIMESTAMP WITH TIME ZONE,
        "stored_at" TIMESTAMP WITH TIME ZONE,
        "status" "public"."payment_receipts_status_enum" NOT NULL DEFAULT 'PENDING',
        "storage_key" character varying(512),
        "mime_type" character varying(120),
        "file_size" integer,
        "sha256" character varying(64),
        "attempt_count" integer NOT NULL DEFAULT 0,
        "next_attempt_at" TIMESTAMP WITH TIME ZONE,
        "last_error" character varying(500),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payment_receipts" PRIMARY KEY ("id"),
        CONSTRAINT "FK_payment_receipts_payment_id" FOREIGN KEY ("payment_id")
          REFERENCES "public"."payments"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_payment_receipts_order_id" FOREIGN KEY ("order_id")
          REFERENCES "public"."orders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_payment_receipts_payment_attempt_id" FOREIGN KEY ("payment_attempt_id")
          REFERENCES "public"."payment_attempts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "CHK_payment_receipts_amount_positive" CHECK ("amount" > 0),
        CONSTRAINT "CHK_payment_receipts_currency_usd" CHECK ("currency" = 'USD'),
        CONSTRAINT "CHK_payment_receipts_transaction_id_non_blank" CHECK (
          char_length(btrim("transaction_id")) > 0
        ),
        CONSTRAINT "CHK_payment_receipts_attempt_count_non_negative" CHECK ("attempt_count" >= 0),
        CONSTRAINT "CHK_payment_receipts_file_size_range" CHECK (
          "file_size" IS NULL OR ("file_size" > 0 AND "file_size" <= 15728640)
        ),
        CONSTRAINT "CHK_payment_receipts_ready_requires_file" CHECK (
          "status" <> 'READY' OR (
            "storage_key" IS NOT NULL AND
            "mime_type" IS NOT NULL AND
            "file_size" IS NOT NULL AND
            "file_size" > 0 AND
            "sha256" IS NOT NULL AND
            "stored_at" IS NOT NULL
          )
        )
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_payment_receipts_provider_transaction"
      ON "public"."payment_receipts" ("provider", "transaction_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_receipts_payment_id"
      ON "public"."payment_receipts" ("payment_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_receipts_order_id"
      ON "public"."payment_receipts" ("order_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_payment_receipts_pending_recovery"
      ON "public"."payment_receipts" ("status", "next_attempt_at")
      WHERE "status" IN ('PENDING', 'FAILED')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_receipts_pending_recovery"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_receipts_order_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_payment_receipts_payment_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_payment_receipts_provider_transaction"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "public"."payment_receipts"`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."payment_receipts_status_enum"`,
    );
  }
}
