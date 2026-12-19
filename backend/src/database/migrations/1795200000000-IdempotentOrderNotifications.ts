import { MigrationInterface, QueryRunner } from 'typeorm';

/** Una notificación por evento y destinatario, incluso bajo escritores concurrentes. */
export class IdempotentOrderNotifications1795200000000 implements MigrationInterface {
  name = 'IdempotentOrderNotifications1795200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "notifications"
      ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(140);
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_notifications_recipient_event"
      ON "notifications" ("user_id", "idempotency_key")
      WHERE "idempotency_key" IS NOT NULL;
    `);
    await queryRunner.query(`
      ALTER TABLE "customer_notifications"
      ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(140);
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_customer_notifications_recipient_event"
      ON "customer_notifications" ("customer_id", "idempotency_key")
      WHERE "idempotency_key" IS NOT NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX IF EXISTS "UQ_customer_notifications_recipient_event"',
    );
    await queryRunner.query(
      'ALTER TABLE "customer_notifications" DROP COLUMN IF EXISTS "idempotency_key"',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS "UQ_notifications_recipient_event"',
    );
    await queryRunner.query(
      'ALTER TABLE "notifications" DROP COLUMN IF EXISTS "idempotency_key"',
    );
  }
}
