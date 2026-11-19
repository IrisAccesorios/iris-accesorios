import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRefundFieldsAndStatusesToPayments1793000000000
  implements MigrationInterface
{
  name = 'AddRefundFieldsAndStatusesToPayments1793000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // La migración 1792999999999 debe haberse confirmado previamente.
    // Agregar columnas de auditoría y conciliación de reembolso
    await queryRunner.query(`
      ALTER TABLE "payments"
      ADD COLUMN IF NOT EXISTS "refund_pending_at" TIMESTAMP WITH TIME ZONE,
      ADD COLUMN IF NOT EXISTS "refund_reference" VARCHAR(255),
      ADD COLUMN IF NOT EXISTS "refund_idempotency_key" VARCHAR(255),
      ADD COLUMN IF NOT EXISTS "refund_reason" VARCHAR(500),
      ADD COLUMN IF NOT EXISTS "refund_failed_reason" VARCHAR(500);
    `);

    // Índices para idempotencia y conciliaciones de soporte
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_payments_refund_idempotency_key"
      ON "payments" ("refund_idempotency_key");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_payments_status_reconciliation"
      ON "payments" ("status")
      WHERE "status" IN ('REFUND_PENDING', 'REFUND_FAILED');
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_payments_status_reconciliation";
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_payments_refund_idempotency_key";
    `);
    await queryRunner.query(`
      ALTER TABLE "payments"
      DROP COLUMN IF EXISTS "refund_failed_reason",
      DROP COLUMN IF EXISTS "refund_reason",
      DROP COLUMN IF EXISTS "refund_idempotency_key",
      DROP COLUMN IF EXISTS "refund_reference",
      DROP COLUMN IF EXISTS "refund_pending_at";
    `);
  }
}

