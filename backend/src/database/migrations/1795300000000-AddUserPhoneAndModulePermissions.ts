import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserPhoneAndModulePermissions1795300000000
  implements MigrationInterface
{
  name = 'AddUserPhoneAndModulePermissions1795300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "phone" character varying(25);
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_module_permissions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "module_code" character varying(50) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_module_permissions" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_user_module_permissions_user_module" UNIQUE ("user_id", "module_code"),
        CONSTRAINT "FK_user_module_permissions_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE CASCADE
      );
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'CHK_user_module_permissions_module_code'
        ) THEN
          ALTER TABLE "user_module_permissions"
          ADD CONSTRAINT "CHK_user_module_permissions_module_code"
          CHECK ("module_code" IN (
            'dashboard', 'suppliers', 'purchases', 'products', 'inventory',
            'customers', 'pos', 'orders', 'sales', 'team', 'cms'
          ));
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_user_module_permissions_module_user"
      ON "user_module_permissions" ("module_code", "user_id");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revertir en producción eliminará todas las asignaciones de user_module_permissions y teléfonos si no existe backup previo.
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_user_module_permissions_module_user";
    `);

    await queryRunner.query(`
      DROP TABLE IF EXISTS "user_module_permissions";
    `);

    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "phone";
    `);
  }
}
