import { MigrationInterface, QueryRunner } from 'typeorm';

export class EnforceUniqueCustomerFavoriteProduct1793624400000
  implements MigrationInterface
{
  name = 'EnforceUniqueCustomerFavoriteProduct1793624400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // La base ya tiene UNIQUE; no borrar favoritos históricos automáticamente.
    // Si una instalación legacy tiene duplicados, detener antes de crear el índice.
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (
          SELECT 1 FROM "customer_favorites"
          GROUP BY "customer_id", "product_id" HAVING COUNT(*) > 1
        ) THEN
          RAISE EXCEPTION 'Hay favoritos duplicados. Revisar los registros antes de aplicar el índice único.';
        END IF;
      END $$;
    `);

    // 03. Asegurar la existencia de la restricción y el índice único compuesto (customerId, productId)
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint 
          WHERE conname = 'UQ_customer_favorite_customer_product'
        ) THEN
          ALTER TABLE "customer_favorites" 
          ADD CONSTRAINT "UQ_customer_favorite_customer_product" 
          UNIQUE ("customer_id", "product_id");
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_customer_favorite_customer_product_unique"
      ON "customer_favorites" ("customer_id", "product_id");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_customer_favorite_customer_product_unique";
    `);
  }
}

