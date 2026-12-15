import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Extiende de forma aditiva e idempotente el ENUM del canal Ecommerce
 * `"public"."payments_payment_method_enum"` agregando el valor `'WOMPI'`,
 * preservando intactos `'CARD'` (histórico) y `'PAY_AT_STORE'`.
 *
 * No modifica ni toca `"pos_payment_method_enum"` ni las tablas POS.
 *
 * Nota PostgreSQL: los nuevos valores agregados con ALTER TYPE ... ADD VALUE
 * deben confirmarse antes de referenciarse en DML/índices posteriores.
 * Ejecutar siempre las migraciones con `--transaction each` (`pnpm run migration:run`).
 */
export class AddWompiToPaymentMethodEnum1795900000000
  implements MigrationInterface
{
  name = 'AddWompiToPaymentMethodEnum1795900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TYPE "public"."payments_payment_method_enum"
      ADD VALUE IF NOT EXISTS 'WOMPI';
    `);
  }

  public async down(): Promise<void> {
    // PostgreSQL no soporta DROP VALUE en tipos ENUM sin recrear el tipo ni
    // arriesgar integridad sobre filas históricas existentes.
    // La reversión operativa segura se realiza mediante el feature flag
    // WOMPI_ENABLED=false sin destruir datos ni alterar filas existentes.
    throw new Error(
      'PostgreSQL no permite eliminar valores de payments_payment_method_enum mediante DROP VALUE. ' +
        'Para revertir operativamente sin pérdida de datos, mantenga WOMPI_ENABLED=false en configuración.',
    );
  }
}
