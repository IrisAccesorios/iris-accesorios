import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * PostgreSQL no permite utilizar un valor agregado al ENUM hasta que la
 * transacción que ejecutó ALTER TYPE ADD VALUE se haya confirmado.
 * Esta migración debe ejecutarse antes de EnforceProductVariantInReservations
 * con --transaction each (nunca con --transaction all).
 */
export class AddAmbiguousHistoricalReservationStatus1793105999000
  implements MigrationInterface
{
  name = 'AddAmbiguousHistoricalReservationStatus1793105999000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TYPE "inventory_reservations_status_enum"
      ADD VALUE IF NOT EXISTS 'AMBIGUOUS_HISTORICAL'
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Eliminar un valor de ENUM exige una sustitución de tipo y puede destruir
    // datos; no hacerlo automáticamente ni marcar la reversión como exitosa.
    throw new Error(
      'Rollback de ENUM bloqueado. Requiere migración inversa específica, ' +
        'revisión de filas y respaldo comprobado.',
    );
  }
}
