import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Elimina la FK heredada que todavía vinculaba carts.customer_id con users.
 * Desde la separación de autenticación e-commerce, esa columna pertenece a
 * customers. Mantener ambas restricciones impedía crear carritos de clientes.
 */
export class FixLegacyCartCustomerForeignKey1790874000006 implements MigrationInterface {
  name = 'FixLegacyCartCustomerForeignKey1790874000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "carts"
      DROP CONSTRAINT IF EXISTS "FK_carts_customer"
    `);

    await queryRunner.query(`
      ALTER TABLE "carts"
      DROP CONSTRAINT IF EXISTS "FK_5a9dade7a4baafc128f8e0d8041"
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conrelid = 'carts'::regclass
            AND conname = 'FK_carts_ecommerce_customer'
        ) THEN
          ALTER TABLE "carts"
          ADD CONSTRAINT "FK_carts_ecommerce_customer"
          FOREIGN KEY ("customer_id") REFERENCES "customers"("id")
          ON DELETE SET NULL;
        END IF;
      END
      $$
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "carts"
      DROP CONSTRAINT IF EXISTS "FK_carts_ecommerce_customer"
    `);

    await queryRunner.query(`
      ALTER TABLE "carts"
      ADD CONSTRAINT "FK_carts_customer"
      FOREIGN KEY ("customer_id") REFERENCES "users"("id")
      ON DELETE SET NULL
    `);
  }
}
