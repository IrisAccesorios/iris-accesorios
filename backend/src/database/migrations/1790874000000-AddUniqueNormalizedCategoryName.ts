import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUniqueNormalizedCategoryName1790874000000
  implements MigrationInterface
{
  name = 'AddUniqueNormalizedCategoryName1790874000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_categories_normalized_name"
      ON "categories" (
        LOWER(REGEXP_REPLACE(TRIM("nombre"), '\\s+', ' ', 'g'))
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_categories_normalized_name"
    `);
  }
}
