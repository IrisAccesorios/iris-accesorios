import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUsernameToUsers1795500000000 implements MigrationInterface {
  name = 'AddUsernameToUsers1795500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Expandir: Agregar columna username inicialmente nullable
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "username" character varying(50);
    `);

    // 2. Rellenar: Poblar determinísticamente usuarios existentes resolviendo colisiones sin alterar password_hash
    await queryRunner.query(`
      DO $$
      DECLARE
        rec RECORD;
        base_user TEXT;
        clean_user TEXT;
        candidate TEXT;
        suffix INT;
      BEGIN
        FOR rec IN SELECT id, email FROM "users" WHERE "username" IS NULL OR "username" = '' ORDER BY "created_at" ASC, "id" ASC LOOP
          base_user := split_part(lower(trim(rec.email)), '@', 1);
          clean_user := regexp_replace(base_user, '[^a-z0-9._-]', '_', 'g');
          IF length(clean_user) < 3 THEN
            clean_user := rpad(clean_user, 3, '0');
          END IF;
          clean_user := substring(clean_user from 1 for 40);

          candidate := clean_user;
          suffix := 1;

          WHILE EXISTS (SELECT 1 FROM "users" WHERE lower("username") = lower(candidate) AND "id" != rec.id) LOOP
            candidate := clean_user || suffix::text;
            suffix := suffix + 1;
          END LOOP;

          UPDATE "users" SET "username" = candidate WHERE "id" = rec.id;
        END LOOP;
      END $$;
    `);

    // 3. Restringir: Aplicar NOT NULL e índice UNIQUE insensible a mayúsculas
    await queryRunner.query(`
      ALTER TABLE "users"
      ALTER COLUMN "username" SET NOT NULL;
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_users_lower_username"
      ON "users" (LOWER("username"));
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_users_lower_username";
    `);

    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "username";
    `);
  }
}
