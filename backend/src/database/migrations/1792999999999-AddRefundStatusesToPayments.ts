import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * PostgreSQL no permite usar los valores de un ENUM que se hayan agregado
 * dentro de la misma transacción. Esta migración debe confirmarse antes de
 * que AddRefundFieldsAndStatusesToPayments cree el índice de conciliación.
 *
 * Ejecutar las migraciones con --transaction each.
 */
export class AddRefundStatusesToPayments1792999999999
  implements MigrationInterface
{
  name = 'AddRefundStatusesToPayments1792999999999';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TYPE "public"."payments_status_enum"
      ADD VALUE IF NOT EXISTS 'REFUND_PENDING';
    `);

    await queryRunner.query(`
      ALTER TYPE "public"."payments_status_enum"
      ADD VALUE IF NOT EXISTS 'REFUND_FAILED';
    `);
  }

  public async down(): Promise<void> {
    // PostgreSQL no ofrece DROP VALUE para ENUM. Una reversión automática
    // podría alterar los estados de pagos existentes o perder información.
    throw new Error(
      'Los valores de payments_status_enum no pueden revertirse automáticamente. ' +
        'Se requiere una migración de reversión auditada.',
    );
  }
}
