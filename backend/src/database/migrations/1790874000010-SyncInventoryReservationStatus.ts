import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El esquema inicial ya contiene ACTIVE, CONSUMED y RELEASED.
 * No recrear el tipo ENUM ni forzar conversiones que reactivan reservas antiguas.
 * El estado se amplía en migraciones posteriores, bajo --transaction each.
 */
export class SyncInventoryReservationStatus1790874000010 implements MigrationInterface {
  name = 'SyncInventoryReservationStatus1790874000010';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const rows: Array<{ enum_labels: string[] | null }> =
      await queryRunner.query(`
      SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS enum_labels
      FROM pg_enum e
      WHERE e.enumtypid = to_regtype('public.inventory_reservations_status_enum')::oid
    `);
    const labels = rows[0]?.enum_labels ?? [];
    if (
      !['ACTIVE', 'CONSUMED', 'RELEASED'].every((label) =>
        labels.includes(label),
      )
    ) {
      throw new Error(
        'inventory_reservations_status_enum no coincide con el esquema base. ' +
          'No se realizará una conversión que pueda cambiar estados históricos; ' +
          'revise los valores actuales y prepare una migración específica.',
      );
    }
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // La migración no cambió el esquema ni los datos.
  }
}
