import { MigrationInterface, QueryRunner } from 'typeorm';

/** Añade el costo congelado en POS sin atribuir costos actuales a ventas históricas. */
export class AddPosHistoricalCostSnapshot1791000000000 implements MigrationInterface {
  name = 'AddPosHistoricalCostSnapshot1791000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sale_details" ADD COLUMN IF NOT EXISTS "unit_cost_snapshot" numeric(12,2)`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_details" DROP CONSTRAINT IF EXISTS "CHK_sale_details_unit_cost_snapshot_non_negative"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_details" ADD CONSTRAINT "CHK_sale_details_unit_cost_snapshot_non_negative" CHECK ("unit_cost_snapshot" IS NULL OR "unit_cost_snapshot" >= 0)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sale_details" DROP CONSTRAINT IF EXISTS "CHK_sale_details_unit_cost_snapshot_non_negative"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_details" DROP COLUMN IF EXISTS "unit_cost_snapshot"`,
    );
  }
}
