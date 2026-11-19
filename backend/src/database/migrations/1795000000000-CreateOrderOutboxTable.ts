import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateOrderOutboxTable1795000000000 implements MigrationInterface {
  name = 'CreateOrderOutboxTable1795000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "order_outbox" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "aggregate_type" character varying(50) NOT NULL DEFAULT 'ORDER',
        "aggregate_id" character varying(100) NOT NULL,
        "event_type" character varying(100) NOT NULL,
        "payload_version" integer NOT NULL DEFAULT 1,
        "payload" jsonb NOT NULL,
        "correlation_id" character varying(100),
        "status" character varying(30) NOT NULL DEFAULT 'PENDING',
        "retry_count" integer NOT NULL DEFAULT 0,
        "max_retries" integer NOT NULL DEFAULT 5,
        "next_retry_at" TIMESTAMP WITH TIME ZONE,
        "error_message" text,
        "published_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_order_outbox" PRIMARY KEY ("id")
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_order_outbox_status_next_retry"
      ON "order_outbox" ("status", "next_retry_at");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_order_outbox_aggregate_id"
      ON "order_outbox" ("aggregate_id");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_order_outbox_correlation_id"
      ON "order_outbox" ("correlation_id");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_order_outbox_correlation_id";
      DROP INDEX IF EXISTS "IDX_order_outbox_aggregate_id";
      DROP INDEX IF EXISTS "IDX_order_outbox_status_next_retry";
      DROP TABLE IF EXISTS "order_outbox";
    `);
  }
}

