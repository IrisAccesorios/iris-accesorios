import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVariantAndBranchToInventoryReservations1792000000000
  implements MigrationInterface
{
  name = 'AddVariantAndBranchToInventoryReservations1792000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "inventory_reservations"
      ADD COLUMN IF NOT EXISTS "inventory_detail_id" uuid,
      ADD COLUMN IF NOT EXISTS "order_item_id" uuid,
      ADD COLUMN IF NOT EXISTS "branch_id" uuid,
      ADD COLUMN IF NOT EXISTS "sku" varchar(100);
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inv_res_inventory_detail_id" ON "inventory_reservations" ("inventory_detail_id");
      CREATE INDEX IF NOT EXISTS "IDX_inv_res_order_item_id" ON "inventory_reservations" ("order_item_id");
      CREATE INDEX IF NOT EXISTS "IDX_inv_res_branch_id" ON "inventory_reservations" ("branch_id");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_inv_res_branch_id";
      DROP INDEX IF EXISTS "IDX_inv_res_order_item_id";
      DROP INDEX IF EXISTS "IDX_inv_res_inventory_detail_id";
      ALTER TABLE "inventory_reservations"
      DROP COLUMN IF EXISTS "sku",
      DROP COLUMN IF EXISTS "branch_id",
      DROP COLUMN IF EXISTS "order_item_id",
      DROP COLUMN IF EXISTS "inventory_detail_id";
    `);
  }
}

