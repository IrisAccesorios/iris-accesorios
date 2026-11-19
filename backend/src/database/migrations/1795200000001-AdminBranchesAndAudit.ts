import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdminBranchesAndAudit1795200000001 implements MigrationInterface {
  name = 'AdminBranchesAndAudit1795200000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "branch_audits" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "branch_id" uuid NOT NULL REFERENCES "branches"("id") ON DELETE RESTRICT,
        "actor_id" uuid NULL,
        "action" varchar(20) NOT NULL,
        "previous_state" jsonb NULL,
        "new_state" jsonb NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      );
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_branch_audits_branch_created"
      ON "branch_audits" ("branch_id", "created_at");
    `);
    await queryRunner.query(`
      INSERT INTO "permissions" ("code", "description") VALUES
        ('branches:read', 'Consultar sucursales desde el ERP'),
        ('branches:create', 'Crear sucursales desde el ERP'),
        ('branches:update', 'Modificar sucursales y disponibilidad de retiro')
      ON CONFLICT ("code") DO NOTHING;
    `);
    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r.id, p.id FROM "roles" r CROSS JOIN "permissions" p
      WHERE r.name IN ('ADMIN', 'SUPERADMIN')
        AND p.code IN ('branches:read', 'branches:create', 'branches:update')
      ON CONFLICT DO NOTHING;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "branch_audits"');
    // Los permisos del sistema y sus asociaciones no se eliminan para evitar
    // revocar roles que hayan sido configurados manualmente tras el despliegue.
  }
}
