import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRememberMeToEcommerceAuthSessions1795400000000
  implements MigrationInterface
{
  name = 'AddRememberMeToEcommerceAuthSessions1795400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ecommerce_auth_sessions"
      ADD COLUMN IF NOT EXISTS "remember_me" boolean NOT NULL DEFAULT false;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ecommerce_auth_sessions"
      DROP COLUMN IF EXISTS "remember_me";
    `);
  }
}
