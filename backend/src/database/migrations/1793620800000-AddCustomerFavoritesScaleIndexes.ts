import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCustomerFavoritesScaleIndexes1793620800000
  implements MigrationInterface
{
  name = 'AddCustomerFavoritesScaleIndexes1793620800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_customer_favorite_created_at"
      ON "customer_favorites" ("created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_customer_favorite_customer_created"
      ON "customer_favorites" ("customer_id", "created_at" DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_customer_favorite_customer_created"
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_customer_favorite_created_at"
    `);
  }
}

