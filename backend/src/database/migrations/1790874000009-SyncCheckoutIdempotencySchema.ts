import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sincroniza la tabla histórica de idempotencia con la entidad utilizada por
 * OrdersService. La ausencia de `response` provocaba un 500 antes de validar
 * el contenido del carrito.
 */
export class SyncCheckoutIdempotencySchema1790874000009 implements MigrationInterface {
  name = 'SyncCheckoutIdempotencySchema1790874000009';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "checkout_idempotencies"
      ADD COLUMN IF NOT EXISTS "response" jsonb
    `);
    await queryRunner.query(`
      ALTER TABLE "checkout_idempotencies"
      ALTER COLUMN "source" DROP NOT NULL
    `);
    // No transformar identificadores históricos inválidos en NULL.
    // Requiere conciliación manual para no perder la clave de idempotencia.
    const invalidIdentifiers: Array<{
      invalid_key_count: number;
      invalid_cart_count: number;
    }> = await queryRunner.query(`
      SELECT
        COUNT(*) FILTER (
          WHERE "key" IS NOT NULL AND "key"::text !~*
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        )::int AS invalid_key_count,
        COUNT(*) FILTER (
          WHERE "cart_id" IS NOT NULL AND "cart_id"::text !~*
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        )::int AS invalid_cart_count
      FROM "checkout_idempotencies"
    `);
    if (
      Number(invalidIdentifiers[0]?.invalid_key_count ?? 0) > 0 ||
      Number(invalidIdentifiers[0]?.invalid_cart_count ?? 0) > 0
    ) {
      throw new Error(
        'checkout_idempotencies contiene identificadores no UUID. ' +
          'Se detuvo la migración para evitar pérdida silenciosa de referencias.',
      );
    }

    await queryRunner.query(`
      ALTER TABLE "checkout_idempotencies"
      ALTER COLUMN "key" TYPE uuid
      USING "key"::text::uuid
    `);
    await queryRunner.query(`
      ALTER TABLE "checkout_idempotencies"
      ALTER COLUMN "cart_id" TYPE uuid
      USING CASE
        WHEN "cart_id"::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN "cart_id"::text::uuid
        ELSE NULL
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "checkout_idempotencies"
      ALTER COLUMN "cart_id" TYPE varchar USING "cart_id"::text
    `);
    await queryRunner.query(`
      ALTER TABLE "checkout_idempotencies"
      ALTER COLUMN "key" TYPE varchar USING "key"::text
    `);
    await queryRunner.query(`
      ALTER TABLE "checkout_idempotencies"
      ALTER COLUMN "source" SET NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "checkout_idempotencies"
      DROP COLUMN IF EXISTS "response"
    `);
  }
}
