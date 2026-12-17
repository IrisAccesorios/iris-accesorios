import { MigrationInterface, QueryRunner } from 'typeorm';

/** Additive-only migration. Never changes ERP Users or password_reset_tokens. */
export class AddEcommerceCustomerPasswordReset1795200000004 implements MigrationInterface {
  name = 'AddEcommerceCustomerPasswordReset1795200000004';
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "credential_version" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = 'public.customers'::regclass
            AND conname = 'CHK_customer_credential_version'
        ) THEN
          ALTER TABLE "customers" ADD CONSTRAINT "CHK_customer_credential_version"
          CHECK ("credential_version" >= 0);
        END IF;
      END $$;
    `);
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS "customer_password_reset_challenges" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "customer_id" uuid NOT NULL,
      "otp_mac" varchar(64) NOT NULL,
      "expires_at" timestamptz NOT NULL,
      "last_sent_at" timestamptz NOT NULL,
      "attempt_count" integer NOT NULL DEFAULT 0,
      "max_attempts" integer NOT NULL DEFAULT 5,
      "verified_at" timestamptz,
      "revoked_at" timestamptz,
      "consumed_at" timestamptz,
      "reset_grant_hash" varchar(64),
      "grant_expires_at" timestamptz,
      "grant_used_at" timestamptz,
      "delivery_status" varchar(12) NOT NULL DEFAULT 'pending',
      "provider_message_id" varchar(120),
      "created_at" timestamptz NOT NULL DEFAULT now(),
      "updated_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_customer_password_reset_challenges" PRIMARY KEY ("id"),
      CONSTRAINT "FK_customer_reset_customer" FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE CASCADE,
      CONSTRAINT "CHK_customer_reset_attempts" CHECK (attempt_count >= 0 AND max_attempts = 5 AND attempt_count <= max_attempts),
      CONSTRAINT "CHK_customer_reset_delivery" CHECK (delivery_status IN ('pending', 'accepted', 'failed', 'unknown')),
      CONSTRAINT "CHK_customer_reset_otp_mac" CHECK (otp_mac ~ '^[0-9a-f]{64}$'),
      CONSTRAINT "CHK_customer_reset_grant_hash" CHECK (reset_grant_hash IS NULL OR reset_grant_hash ~ '^[0-9a-f]{64}$')
    )`);
    // Si la tabla ya existía por una ejecución manual parcial, completar
    // sus restricciones obligatorias en lugar de omitirlas silenciosamente.
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.customer_password_reset_challenges'::regclass AND conname = 'PK_customer_password_reset_challenges') THEN
          ALTER TABLE "customer_password_reset_challenges" ADD CONSTRAINT "PK_customer_password_reset_challenges" PRIMARY KEY ("id");
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.customer_password_reset_challenges'::regclass AND conname = 'FK_customer_reset_customer') THEN
          ALTER TABLE "customer_password_reset_challenges" ADD CONSTRAINT "FK_customer_reset_customer" FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.customer_password_reset_challenges'::regclass AND conname = 'CHK_customer_reset_attempts') THEN
          ALTER TABLE "customer_password_reset_challenges" ADD CONSTRAINT "CHK_customer_reset_attempts" CHECK (attempt_count >= 0 AND max_attempts = 5 AND attempt_count <= max_attempts);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.customer_password_reset_challenges'::regclass AND conname = 'CHK_customer_reset_delivery') THEN
          ALTER TABLE "customer_password_reset_challenges" ADD CONSTRAINT "CHK_customer_reset_delivery" CHECK (delivery_status IN ('pending', 'accepted', 'failed', 'unknown'));
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.customer_password_reset_challenges'::regclass AND conname = 'CHK_customer_reset_otp_mac') THEN
          ALTER TABLE "customer_password_reset_challenges" ADD CONSTRAINT "CHK_customer_reset_otp_mac" CHECK (otp_mac ~ '^[0-9a-f]{64}$');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.customer_password_reset_challenges'::regclass AND conname = 'CHK_customer_reset_grant_hash') THEN
          ALTER TABLE "customer_password_reset_challenges" ADD CONSTRAINT "CHK_customer_reset_grant_hash" CHECK (reset_grant_hash IS NULL OR reset_grant_hash ~ '^[0-9a-f]{64}$');
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_customer_reset_customer_created" ON "customer_password_reset_challenges" ("customer_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_customer_reset_customer_sent" ON "customer_password_reset_challenges" ("customer_id", "last_sent_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_customer_reset_expiration" ON "customer_password_reset_challenges" ("expires_at")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_customer_reset_grant_hash" ON "customer_password_reset_challenges" ("reset_grant_hash") WHERE "reset_grant_hash" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_customer_one_open_reset" ON "customer_password_reset_challenges" ("customer_id") WHERE "revoked_at" IS NULL AND "consumed_at" IS NULL`,
    );
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS "customer_password_reset_rate_limits" (
      "scope_key" varchar(64) NOT NULL,
      "endpoint" varchar(12) NOT NULL,
      "bucket" bigint NOT NULL,
      "hits" integer NOT NULL DEFAULT 1,
      "expires_at" timestamptz NOT NULL,
      CONSTRAINT "PK_customer_reset_rate_limits" PRIMARY KEY ("scope_key", "endpoint", "bucket"),
      CONSTRAINT "CHK_customer_reset_rate_hits" CHECK (hits > 0)
    )`);
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.customer_password_reset_rate_limits'::regclass AND conname = 'PK_customer_reset_rate_limits') THEN
          ALTER TABLE "customer_password_reset_rate_limits" ADD CONSTRAINT "PK_customer_reset_rate_limits" PRIMARY KEY ("scope_key", "endpoint", "bucket");
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.customer_password_reset_rate_limits'::regclass AND conname = 'CHK_customer_reset_rate_hits') THEN
          ALTER TABLE "customer_password_reset_rate_limits" ADD CONSTRAINT "CHK_customer_reset_rate_hits" CHECK (hits > 0);
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_customer_reset_rate_expiration" ON "customer_password_reset_rate_limits" ("expires_at")`,
    );
  }
  public async down(_queryRunner: QueryRunner): Promise<void> {
    throw new Error(
      'Reversión automática bloqueada: borraría registros de recuperación del ecommerce. ' +
        'Prepare una migración inversa revisada y un respaldo antes de revertir.',
    );
  }
}
