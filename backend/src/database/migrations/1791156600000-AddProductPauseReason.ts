import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddProductPauseReason1791156600000 implements MigrationInterface {
  name = 'AddProductPauseReason1791156600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DO $$ BEGIN
        CREATE TYPE "product_pause_reason_enum" AS ENUM ('OUT_OF_STOCK', 'MANUAL');
       EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "pause_reason" "product_pause_reason_enum"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "products" DROP COLUMN IF EXISTS "pause_reason"`,
    );
    await queryRunner.query(`DROP TYPE IF EXISTS "product_pause_reason_enum"`);
  }
}
