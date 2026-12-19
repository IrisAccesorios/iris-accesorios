import { MigrationInterface, QueryRunner } from 'typeorm';

export class ClearDiscontinuedProductInventoryId1795900004000 implements MigrationInterface {
  name = 'ClearDiscontinuedProductInventoryId1795900004000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "products"
      SET "inventory_id" = NULL
      WHERE "inventory_id" IS NOT NULL
        AND ("status" = 'DISCONTINUED' OR "deleted_at" IS NOT NULL)
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Limpieza de datos históricos no reversible de forma determinista
  }
}
