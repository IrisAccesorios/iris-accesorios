import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePosServicesTable1790874000013 implements MigrationInterface {
  name = 'CreatePosServicesTable1790874000013';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "pos_service_status_enum" AS ENUM('ACTIVE', 'INACTIVE');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "pos_services" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(200) NOT NULL,
        "description" text,
        "price" numeric(10,2) NOT NULL,
        "status" "pos_service_status_enum" NOT NULL DEFAULT 'ACTIVE',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_pos_services" PRIMARY KEY ("id")
      );
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pos_services_lower_name"
      ON "pos_services" (LOWER("name"))
      WHERE "deleted_at" IS NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_services_status"
      ON "pos_services" ("status");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pos_services_created_at"
      ON "pos_services" ("created_at");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_pos_services_created_at";
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_pos_services_status";
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_pos_services_lower_name";
    `);

    await queryRunner.query(`
      DROP TABLE IF EXISTS "pos_services" CASCADE;
    `);

    await queryRunner.query(`
      DROP TYPE IF EXISTS "pos_service_status_enum";
    `);
  }
}
