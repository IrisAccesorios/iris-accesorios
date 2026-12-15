import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFiscalFieldsToSuppliers1795700000000
  implements MigrationInterface
{
  name = 'AddFiscalFieldsToSuppliers1795700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "suppliers"
        ADD COLUMN IF NOT EXISTS "nrc" character varying(20),
        ADD COLUMN IF NOT EXISTS "taxpayer_type" character varying(40),
        ADD COLUMN IF NOT EXISTS "nit" character varying(25),
        ADD COLUMN IF NOT EXISTS "economic_activity" character varying(200);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "suppliers"
        DROP COLUMN IF EXISTS "economic_activity",
        DROP COLUMN IF EXISTS "nit",
        DROP COLUMN IF EXISTS "taxpayer_type",
        DROP COLUMN IF EXISTS "nrc";
    `);
  }
}
