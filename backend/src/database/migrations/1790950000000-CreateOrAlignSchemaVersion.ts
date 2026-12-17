import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ============================================================================
 * Migración Canónica: Creación y Alineación Definitiva de schema_version
 * Estándar: EST-DBA-GOV-SCHEMA-VERSION-001 / EST-DBA-FSM-LIFECYCLE-002
 * ============================================================================
 * Objetivos:
 *  1. Asegurar o alinear la tabla `schema_version` con todos sus campos formales:
 *     id, version, status, checksum, applied_at, is_current, executed_by, diagnostics.
 *  2. Imponer el índice de unicidad parcial en PostgreSQL:
 *     CREATE UNIQUE INDEX idx_schema_version_current ON schema_version (is_current) WHERE is_current = TRUE;
 *  3. Instalar la función y trigger de verificación de transiciones de estado de la FSM.
 *  4. Total desacople e inmutabilidad respecto a la tabla `migrations` de TypeORM.
 * ============================================================================
 */
export class CreateOrAlignSchemaVersion1790950000000 implements MigrationInterface {
  name = 'CreateOrAlignSchemaVersion1790950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Crear tabla si no existe
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.schema_version (
        id BIGSERIAL PRIMARY KEY,
        version VARCHAR(32),
        status VARCHAR(30) NOT NULL DEFAULT 'UNVERSIONED',
        checksum VARCHAR(64) NOT NULL DEFAULT '0000000000000000000000000000000000000000000000000000000000000000',
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        is_current BOOLEAN NOT NULL DEFAULT FALSE,
        executed_by VARCHAR(120) NOT NULL DEFAULT 'system@initialization',
        diagnostics JSONB NOT NULL DEFAULT '{}'::jsonb
      );
    `);

    // 2. Alinear columnas en caso de tablas preexistentes con esquema preliminar
    await queryRunner.query(`
      DO $$
      BEGIN
        -- Asegurar secuencia de id
        IF pg_get_serial_sequence('public.schema_version', 'id') IS NULL THEN
          CREATE SEQUENCE IF NOT EXISTS public.schema_version_id_seq;
          ALTER TABLE public.schema_version ALTER COLUMN id TYPE BIGINT;
          ALTER TABLE public.schema_version ALTER COLUMN id SET DEFAULT nextval('public.schema_version_id_seq');
          ALTER SEQUENCE public.schema_version_id_seq OWNED BY public.schema_version.id;
          PERFORM setval('public.schema_version_id_seq', COALESCE((SELECT MAX(id) FROM public.schema_version), 1));
        END IF;

        -- Agregar checksum si falta
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns 
          WHERE table_schema = 'public' AND table_name = 'schema_version' AND column_name = 'checksum'
        ) THEN
          ALTER TABLE public.schema_version 
          ADD COLUMN checksum VARCHAR(64) NOT NULL DEFAULT '0000000000000000000000000000000000000000000000000000000000000000';
        END IF;

        -- Agregar applied_at si falta (migrar desde created_at si existe)
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns 
          WHERE table_schema = 'public' AND table_name = 'schema_version' AND column_name = 'applied_at'
        ) THEN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_schema = 'public' AND table_name = 'schema_version' AND column_name = 'created_at'
          ) THEN
            ALTER TABLE public.schema_version ADD COLUMN applied_at TIMESTAMPTZ;
            UPDATE public.schema_version SET applied_at = created_at WHERE applied_at IS NULL;
            ALTER TABLE public.schema_version ALTER COLUMN applied_at SET NOT NULL;
            ALTER TABLE public.schema_version ALTER COLUMN applied_at SET DEFAULT CURRENT_TIMESTAMP;
          ELSE
            ALTER TABLE public.schema_version ADD COLUMN applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
          END IF;
        END IF;

        -- Agregar is_current si falta
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns 
          WHERE table_schema = 'public' AND table_name = 'schema_version' AND column_name = 'is_current'
        ) THEN
          ALTER TABLE public.schema_version ADD COLUMN is_current BOOLEAN NOT NULL DEFAULT FALSE;
        END IF;

        -- Agregar executed_by si falta (migrar desde applied_by si existe)
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns 
          WHERE table_schema = 'public' AND table_name = 'schema_version' AND column_name = 'executed_by'
        ) THEN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_schema = 'public' AND table_name = 'schema_version' AND column_name = 'applied_by'
          ) THEN
            ALTER TABLE public.schema_version RENAME COLUMN applied_by TO executed_by;
          ELSE
            ALTER TABLE public.schema_version ADD COLUMN executed_by VARCHAR(120) NOT NULL DEFAULT 'system@initialization';
          END IF;
        END IF;

        -- Agregar diagnostics si falta (migrar desde audit_summary o description si existe)
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns 
          WHERE table_schema = 'public' AND table_name = 'schema_version' AND column_name = 'diagnostics'
        ) THEN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_schema = 'public' AND table_name = 'schema_version' AND column_name = 'audit_summary'
          ) THEN
            ALTER TABLE public.schema_version RENAME COLUMN audit_summary TO diagnostics;
          ELSE
            ALTER TABLE public.schema_version ADD COLUMN diagnostics JSONB NOT NULL DEFAULT '{}'::jsonb;
            IF EXISTS (
              SELECT 1 FROM information_schema.columns 
              WHERE table_schema = 'public' AND table_name = 'schema_version' AND column_name = 'description'
            ) THEN
              UPDATE public.schema_version 
              SET diagnostics = jsonb_build_object('legacy_description', description)
              WHERE description IS NOT NULL;

              NULL; -- Conservamos esta columna histórica para evitar pérdida de datos.
            END IF;

            IF EXISTS (
              SELECT 1 FROM information_schema.columns 
              WHERE table_schema = 'public' AND table_name = 'schema_version' AND column_name = 'created_at'
            ) THEN

              NULL; -- Conservamos esta columna histórica para evitar pérdida de datos.
            END IF;

            IF EXISTS (
              SELECT 1 FROM information_schema.columns 
              WHERE table_schema = 'public' AND table_name = 'schema_version' AND column_name = 'updated_at'
            ) THEN

              NULL; -- Conservamos esta columna histórica para evitar pérdida de datos.
            END IF;
          END IF;
        END IF;

      END $$;
    `);

    // 3. Crear índice de unicidad parcial (hace físicamente imposible tener más de un is_current = TRUE)
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_schema_version_current 
      ON public.schema_version (is_current) 
      WHERE is_current = TRUE;
    `);

    // 4. Índices secundarios para auditoría
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_schema_version_version ON public.schema_version (version);
      CREATE INDEX IF NOT EXISTS idx_schema_version_applied_at ON public.schema_version (applied_at DESC);
      CREATE INDEX IF NOT EXISTS idx_schema_version_checksum ON public.schema_version (checksum);
    `);

    // 5. Constraints de chequeo defensivo y eliminación de restricción obsoleta de fila única
    await queryRunner.query(`
      DO $$
      BEGIN
        -- Eliminar constraints obsoletas previas para permitir historial y estados completos de auditoría
        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'schema_version_single_row'
        ) THEN
          ALTER TABLE public.schema_version DROP CONSTRAINT schema_version_single_row;
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'schema_version_status_check'
        ) THEN
          ALTER TABLE public.schema_version DROP CONSTRAINT schema_version_status_check;
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'chk_schema_version_status'
        ) THEN
          ALTER TABLE public.schema_version 
          ADD CONSTRAINT chk_schema_version_status 
          CHECK (status IN ('UNVERSIONED', 'BASELINED', 'MIGRATING', 'UP_TO_DATE', 'ERROR', 'PENDING', 'APPLYING', 'APPLIED', 'ACCEPTED', 'FAILED', 'ROLLBACK', 'SUPERSEDED'));
        END IF;
      END $$;
    `);

    // 6. Trigger PL/pgSQL para reforzar la máquina de estados FSM
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.fn_enforce_schema_state_transition()
      RETURNS TRIGGER AS $$
      DECLARE
        v_prev_status VARCHAR(30);
      BEGIN
        -- Solo evaluar cuando se intenta activar como versión vigente
        IF NEW.is_current = TRUE THEN
          SELECT status INTO v_prev_status
          FROM public.schema_version
          WHERE is_current = TRUE AND id <> COALESCE(NEW.id, -1)
          ORDER BY id DESC
          LIMIT 1;

          IF v_prev_status IS NOT NULL THEN
            IF v_prev_status = 'BASELINED' AND NEW.status NOT IN ('MIGRATING') THEN
              RAISE EXCEPTION 'Transición ilegal FSM: Desde BASELINED solo se permite MIGRATING (Intento: %)', NEW.status
                USING ERRCODE = '22023';
            ELSIF v_prev_status = 'MIGRATING' AND NEW.status NOT IN ('UP_TO_DATE', 'ERROR', 'FAILED') THEN
              RAISE EXCEPTION 'Transición ilegal FSM: Desde MIGRATING solo se permite UP_TO_DATE o ERROR (Intento: %)', NEW.status
                USING ERRCODE = '22023';
            ELSIF v_prev_status = 'UP_TO_DATE' AND NEW.status NOT IN ('MIGRATING') THEN
              RAISE EXCEPTION 'Transición ilegal FSM: Desde UP_TO_DATE solo se permite pasar a MIGRATING (Intento: %)', NEW.status
                USING ERRCODE = '22023';
            ELSIF v_prev_status = 'ERROR' AND NEW.status NOT IN ('MIGRATING') THEN
              RAISE EXCEPTION 'Transición ilegal FSM: Desde ERROR solo se permite reintentar hacia MIGRATING (Intento: %)', NEW.status
                USING ERRCODE = '22023';
            END IF;
          END IF;
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS trg_enforce_schema_state_transition ON public.schema_version;

      CREATE TRIGGER trg_enforce_schema_state_transition
      BEFORE INSERT OR UPDATE ON public.schema_version
      FOR EACH ROW
      WHEN (NEW.is_current = TRUE)
      EXECUTE FUNCTION public.fn_enforce_schema_state_transition();
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS trg_enforce_schema_state_transition ON public.schema_version;`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS public.fn_enforce_schema_state_transition();`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS idx_schema_version_current;`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_schema_version_version;`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_schema_version_applied_at;`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_schema_version_checksum;`,
    );
  }
}
