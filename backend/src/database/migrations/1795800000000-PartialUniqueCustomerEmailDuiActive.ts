import { MigrationInterface, QueryRunner } from 'typeorm';

export class PartialUniqueCustomerEmailDuiActive1795800000000
  implements MigrationInterface
{
  name = 'PartialUniqueCustomerEmailDuiActive1795800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE
        constraint_rec RECORD;
      BEGIN
        FOR constraint_rec IN
          SELECT c.conname
          FROM pg_constraint c
          JOIN pg_attribute a
            ON a.attrelid = c.conrelid
           AND a.attnum = ANY(c.conkey)
          WHERE c.conrelid = 'public.customers'::regclass
            AND c.contype = 'u'
            AND array_length(c.conkey, 1) = 1
            AND a.attname IN ('email', 'dui')
        LOOP
          EXECUTE format('ALTER TABLE "customers" DROP CONSTRAINT IF EXISTS %I', constraint_rec.conname);
        END LOOP;
      END $$;
    `);

    await queryRunner.query(`
      ALTER TABLE "customers"
        DROP CONSTRAINT IF EXISTS "UQ_8536b8b85c06969f84f0c098b03",
        DROP CONSTRAINT IF EXISTS "UQ_cc2cf0dea787b2cb025341bb7f1"
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_customers_lower_email_active"
      ON "customers" (LOWER("email"))
      WHERE "deleted_at" IS NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_customers_dui_active"
      ON "customers" ("dui")
      WHERE "deleted_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_customers_lower_email_active"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_customers_dui_active"`);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM "customers" GROUP BY "email" HAVING COUNT(*) > 1
        ) THEN
          ALTER TABLE "customers"
            ADD CONSTRAINT "UQ_8536b8b85c06969f84f0c098b03" UNIQUE ("email");
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM "customers" GROUP BY "dui" HAVING COUNT(*) > 1
        ) THEN
          ALTER TABLE "customers"
            ADD CONSTRAINT "UQ_cc2cf0dea787b2cb025341bb7f1" UNIQUE ("dui");
        END IF;
      END $$;
    `);
  }
}
