import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddIdempotencyFieldsToOrdersAndCheckoutIdempotency1794000000000
  implements MigrationInterface
{
  name = 'AddIdempotencyFieldsToOrdersAndCheckoutIdempotency1794000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "orders"
      ADD COLUMN IF NOT EXISTS "idempotency_key" VARCHAR(255);
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_orders_idempotency_key"
      ON "orders" ("idempotency_key")
      WHERE "idempotency_key" IS NOT NULL;
    `);

    await queryRunner.query(`
      ALTER TABLE "checkout_idempotencies"
      ADD COLUMN IF NOT EXISTS "calculated_total" NUMERIC(12, 2),
      ADD COLUMN IF NOT EXISTS "cart_snapshot" JSONB;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "checkout_idempotencies"
      DROP COLUMN IF EXISTS "cart_snapshot",
      DROP COLUMN IF EXISTS "calculated_total";
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_orders_idempotency_key";
    `);

    await queryRunner.query(`
      ALTER TABLE "orders"
      DROP COLUMN IF EXISTS "idempotency_key";
    `);
  }
}

