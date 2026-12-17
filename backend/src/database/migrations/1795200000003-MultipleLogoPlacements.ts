import { MigrationInterface, QueryRunner } from 'typeorm';

export class MultipleLogoPlacements1795200000003 implements MigrationInterface {
  name = 'MultipleLogoPlacements1795200000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "content_logo_config"
      ADD COLUMN IF NOT EXISTS "placement" varchar(20)`);
    // El logo singleton heredado pasa a ser el del encabezado.
    await queryRunner.query(`UPDATE "content_logo_config"
      SET "placement" = 'store_header' WHERE "placement" IS NULL`);
    await queryRunner.query(`ALTER TABLE "content_logo_config"
      ALTER COLUMN "placement" SET DEFAULT 'store_header'`);
    await queryRunner.query(`ALTER TABLE "content_logo_config"
      ALTER COLUMN "placement" SET NOT NULL`);
    await queryRunner.query('DROP INDEX IF EXISTS "uq_logo_singleton"');
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "uq_logo_placement"
      ON "content_logo_config" ("placement")`);
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = 'public.content_logo_config'::regclass
            AND conname = 'CHK_logo_placement'
        ) THEN
          ALTER TABLE "content_logo_config"
          ADD CONSTRAINT "CHK_logo_placement"
          CHECK ("placement" IN ('erp', 'store_header', 'store_footer'));
        END IF;
      END $$;
    `);
    // singleton_key=1 se conserva para compatibilidad con datos históricos;
    // dejó de ser único porque ahora una fila corresponde a cada ubicación.
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const extras: Array<{ placement: string }> = await queryRunner.query(`
      SELECT "placement" FROM "content_logo_config" WHERE "placement" != 'store_header' LIMIT 1`);
    if (extras.length) {
      throw new Error(
        'No se puede revertir logos múltiples sin perder configuraciones erp/store_footer',
      );
    }
    await queryRunner.query(
      'ALTER TABLE "content_logo_config" DROP CONSTRAINT IF EXISTS "CHK_logo_placement"',
    );
    await queryRunner.query('DROP INDEX IF EXISTS "uq_logo_placement"');
    await queryRunner.query(
      'ALTER TABLE "content_logo_config" DROP COLUMN IF EXISTS "placement"',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "uq_logo_singleton" ON "content_logo_config" ("singleton_key")',
    );
  }
}
