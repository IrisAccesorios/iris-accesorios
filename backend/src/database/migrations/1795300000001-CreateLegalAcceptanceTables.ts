import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migración aditiva. Registra la aceptación del documento y su versión
 * sin modificar clientes, pedidos ni migraciones históricas.
 *
 * Ejecutar desde TypeORM con el historial de migraciones de Neon sincronizado.
 */
export class CreateLegalAcceptanceTables1795300000001 implements MigrationInterface {
  name = 'CreateLegalAcceptanceTables1795300000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Los IDs existentes de customers y orders son UUID.
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "customer_legal_acceptances" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "customer_id" uuid NOT NULL,
        "document_type" character varying(20) NOT NULL,
        "version_id" character varying(128) NOT NULL,
        "accepted_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "ip_address" character varying(45),
        "user_agent" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_customer_legal_acceptances" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_customer_legal_acceptances_document_version"
          UNIQUE ("customer_id", "document_type", "version_id"),
        CONSTRAINT "FK_customer_legal_acceptances_customer"
          FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "order_legal_acceptances" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "order_id" uuid NOT NULL,
        "document_type" character varying(20) NOT NULL,
        "version_id" character varying(128) NOT NULL,
        "accepted_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "ip_address" character varying(45),
        "user_agent" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_order_legal_acceptances" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_order_legal_acceptances_document_version"
          UNIQUE ("order_id", "document_type", "version_id"),
        CONSTRAINT "FK_order_legal_acceptances_order"
          FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE
      )
    `);

    // Si alguien creó las tablas parcialmente en Neon, nunca ocultar ese estado.
    // Aseguramos la presencia y tipo de cada columna antes de tocar restricciones.
    await queryRunner.query(`
      DO $migration$
      DECLARE
        t text;
        invalid_columns text;
      BEGIN
        FOREACH t IN ARRAY ARRAY['customer_legal_acceptances', 'order_legal_acceptances'] LOOP
          WITH expected(column_name, data_type, is_nullable) AS (
            VALUES
              ('id', 'uuid', 'NO'),
              (CASE WHEN t = 'customer_legal_acceptances' THEN 'customer_id' ELSE 'order_id' END, 'uuid', 'NO'),
              ('document_type', 'character varying', 'NO'),
              ('version_id', 'character varying', 'NO'),
              ('accepted_at', 'timestamp with time zone', 'NO'),
              ('ip_address', 'character varying', 'YES'),
              ('user_agent', 'text', 'YES'),
              ('created_at', 'timestamp with time zone', 'NO')
          )
          SELECT string_agg(e.column_name, ', ' ORDER BY e.column_name)
            INTO invalid_columns
          FROM expected e
          LEFT JOIN information_schema.columns c
            ON c.table_schema = current_schema()
           AND c.table_name = t
           AND c.column_name = e.column_name
          WHERE c.column_name IS NULL
             OR c.data_type <> e.data_type
             OR c.is_nullable <> e.is_nullable;

          IF invalid_columns IS NOT NULL THEN
            RAISE EXCEPTION
              'La tabla % existe con columnas faltantes o tipos/nulabilidad incompatibles: %. No se alteró ni eliminó información.',
              t, invalid_columns;
          END IF;
        END LOOP;
      END
      $migration$;
    `);

    // Completar restricciones de instalaciones manuales parciales.
    await queryRunner.query(`
      DO $migration$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint
           WHERE conrelid = 'customer_legal_acceptances'::regclass
             AND contype = 'p') THEN
          ALTER TABLE "customer_legal_acceptances"
            ADD CONSTRAINT "PK_customer_legal_acceptances" PRIMARY KEY ("id");
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint
           WHERE conrelid = 'customer_legal_acceptances'::regclass
             AND conname = 'UQ_customer_legal_acceptances_document_version') THEN
          ALTER TABLE "customer_legal_acceptances"
            ADD CONSTRAINT "UQ_customer_legal_acceptances_document_version"
            UNIQUE ("customer_id", "document_type", "version_id");
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint
           WHERE conrelid = 'customer_legal_acceptances'::regclass
             AND conname = 'FK_customer_legal_acceptances_customer') THEN
          ALTER TABLE "customer_legal_acceptances"
            ADD CONSTRAINT "FK_customer_legal_acceptances_customer"
            FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_constraint
           WHERE conrelid = 'order_legal_acceptances'::regclass
             AND contype = 'p') THEN
          ALTER TABLE "order_legal_acceptances"
            ADD CONSTRAINT "PK_order_legal_acceptances" PRIMARY KEY ("id");
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint
           WHERE conrelid = 'order_legal_acceptances'::regclass
             AND conname = 'UQ_order_legal_acceptances_document_version') THEN
          ALTER TABLE "order_legal_acceptances"
            ADD CONSTRAINT "UQ_order_legal_acceptances_document_version"
            UNIQUE ("order_id", "document_type", "version_id");
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint
           WHERE conrelid = 'order_legal_acceptances'::regclass
             AND conname = 'FK_order_legal_acceptances_order') THEN
          ALTER TABLE "order_legal_acceptances"
            ADD CONSTRAINT "FK_order_legal_acceptances_order"
            FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;
        END IF;
      END
      $migration$;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_customer_legal_acceptances_customer_accepted"
      ON "customer_legal_acceptances" ("customer_id", "accepted_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_order_legal_acceptances_order_accepted"
      ON "order_legal_acceptances" ("order_id", "accepted_at" DESC)
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Evidencia legal: una reversión automática no debe borrar aceptaciones.
    throw new Error(
      'Reversión bloqueada: borraría el historial de aceptaciones legales. ' +
        'Prepare una migración inversa revisada y un respaldo antes de proceder.',
    );
  }
}
