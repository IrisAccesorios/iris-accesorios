import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Alinea el esquema de order_status_history con OrderStatusHistory.
 * La columna es nullable para conservar íntegramente los historiales previos.
 * No modificar la migración inicial que ya puede estar registrada.
 */
export class AddOrderStatusHistoryCorrelationId1795100000000
  implements MigrationInterface
{
  name = 'AddOrderStatusHistoryCorrelationId1795100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "public"."order_status_history"
      ADD COLUMN IF NOT EXISTS "correlation_id" character varying(100);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Evitar eliminar identificadores de correlación ya guardados.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'order_status_history'
            AND column_name = 'correlation_id'
        ) THEN
          IF EXISTS (
            SELECT 1 FROM "public"."order_status_history"
            WHERE "correlation_id" IS NOT NULL
          ) THEN
            RAISE EXCEPTION 'No se puede eliminar order_status_history.correlation_id porque tiene datos';
          END IF;
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      ALTER TABLE "public"."order_status_history"
      DROP COLUMN IF EXISTS "correlation_id";
    `);
  }
}
