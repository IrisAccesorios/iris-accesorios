# Especificación Arquitectónica: Modelo Conceptual y Máquina de Estados del Ciclo de Vida de Base de Datos

**Código del Estándar:** `EST-DBA-FSM-LIFECYCLE-002`  
**Rol:** Lead Data Architect & Ingeniero de Sistemas Distribuidos  
**Clasificación:** Arquitectura de Datos / Resiliencia & Gobernanza  
**Versión:** `1.0.0`  
**Fecha:** Octubre 2026  

---

## 1. Definición Formal de Estados del Ciclo de Vida

El ciclo de vida del esquema de base de datos se modela como una **Máquina de Estados Finita Determinista (FSM)**. Cada estado representa una condición verificable del catálogo físico de PostgreSQL y su alineación con el historial de migraciones de TypeORM.

```
   ┌───────────────┐
   │  UNVERSIONED  │
   └───────┬───────┘
           │ (Auditoría BE-DB-07 Aprobada)
           ▼
    ┌─────────────┐     (Inicio Migración)      ┌─────────────┐
    │  BASELINED  ├────────────────────────────►│  MIGRATING  │◄──┐
    └─────────────┘                             └──────┬──────┘   │
                                                       │          │ (Reintento /
           ┌───────────────────────────────────────────┴──┐       │  Rollback)
           ▼                                              ▼       │
    ┌─────────────┐        (Nueva Migración)       ┌───────────┐  │
    │ UP_TO_DATE  ├───────────────────────────────►│   ERROR   ├──┘
    └─────────────┘                                └───────────┘
```

---

### 1.1. `UNVERSIONED`
- **Definición Semántica:** Instancia de base de datos (con o sin tablas preexistentes) que carece de registro formal en `schema_version` y cuyo estado arquitectónico no ha sido certificado ni vinculado a una versión lógica SemVer.
- **Criterio de Evidencia Física en PostgreSQL:**
  - `to_regclass('public.schema_version') IS NULL`, o bien
  - `(SELECT COUNT(*) FROM public.schema_version WHERE is_current = TRUE) = 0`.
- **Condición de Salida:** Superar con éxito la auditoría canónica de integridad estructural (BE-DB-07 / `db-baseline.ts`) y registrar la línea base oficial.

---

### 1.2. `BASELINED`
- **Definición Semántica:** Base de datos cuya topología física (tablas core, claves primarias, claves foráneas, índices y la invariante de negocio `Department → District`) ha sido auditada, validada y certificada contra el catálogo canónico canónico v1.0.0. Representa el punto de partida oficial e inmutable del sistema.
- **Criterio de Evidencia Física:**
  - Existe una fila en `schema_version` con `status = 'BASELINED'`, `is_current = TRUE` y `version = '1.0.0'`.
  - El campo `checksum` coincide con el hash SHA-256 canónico del catálogo auditado.
  - Cero discrepancias en tablas nucleares (`missingCoreTables = []`).
- **Condición de Salida:** Entrada en un proceso controlado de actualización (`MIGRATING`).

---

### 1.3. `MIGRATING`
- **Definición Semántica:** Estado transitorio exclusivo que señala la ejecución activa de una o más migraciones de base de datos. Bloquea escrituras concurrentes de DDL y previene que otros workers o pods inicien migraciones simultáneas (Mutex Distribuido / Lease).
- **Metadatos Mandatorios Requeridos:**
  - `migration_started_at`: Timestamp UTC del inicio del proceso.
  - `previous_version`: Versión SemVer estable previa a la migración.
  - `lock_lease_expires_at`: Marca temporal de expiración de arriendo (*lease*) para detección automática de procesos colgados (*stale lock*).
  - `worker_node_id`: Identificador del pod, runner CI/CD o proceso ejecutor.
- **Condición de Salida:**
  - `UP_TO_DATE`: Tras la aplicación exitosa del 100% de migraciones y verificación física.
  - `ERROR`: Ante cualquier fallo DDL, violación de constraints o timeout.

---

### 1.4. `UP_TO_DATE`
- **Definición Semántica:** Estado de estabilidad operativa máxima. Certifica que la base de datos se encuentra sincronizada con la última versión de la aplicación, sin migraciones pendientes en TypeORM y habiendo superado los tests de sanidad estructural.
- **Criterio de Evidencia Técnica Estricto:**
  1. **Cero Migraciones Pendientes:** La consulta programática de TypeORM (`migration:show` / `getPendingMigrations()`) retorna arreglo vacío (`length === 0`).
  2. **Integridad de Catálogo:** Todas las tablas y relaciones definidas en el release están presentes físicamente en `information_schema.tables` y `pg_constraint`.
  3. **Vigencia Única:** Existe exactamente una fila con `is_current = TRUE` y `status = 'UP_TO_DATE'`.
- **Condición de Salida:** Desencadenamiento de un nuevo despliegue (`MIGRATING`).

---

### 1.5. `ERROR`
- **Definición Semántica:** Estado terminal de anomalía asignado cuando una migración o verificación física falla. **Nunca borra el registro de la versión previa**, garantizando trazabilidad forense completa sin alterar la tabla nativa `migrations` de TypeORM.
- **Estructura Requerida del Payload JSONB (`diagnostics`):**
```json
{
  "error_type": "MIGRATION_EXECUTION_FAILURE",
  "error_message": "relation \"districts\" does not exist: foreign key constraint cannot be created",
  "failed_migration": "1790900000000-AlignSchemaAndRelations",
  "failed_step": "CREATE_FOREIGN_KEY_DEPARTMENTS_DISTRICTS",
  "previous_stable_version": "1.0.0",
  "previous_checksum": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "failed_at": "2026-10-04T18:15:30.123Z",
  "execution_duration_ms": 1420,
  "stack_trace": "QueryFailedError: relation \"districts\" does not exist\n    at PostgresQueryRunner.query (/backend/node_modules/typeorm/driver/postgres/PostgresQueryRunner.js:299:19)\n    at AlignSchemaAndRelations1790900000000.up (/backend/src/database/migrations/1790900000000-AlignSchemaAndRelations.ts:45:9)",
  "recovery_action_recommended": "RETRY_WITH_ROLLBACK_VERIFICATION"
}
```

---

## 2. Máquina y Grafo de Transiciones Permitidas

### 2.1. Matriz de Transiciones de Estado ($5 \times 5$)

| Estado Origen (`FROM`) | Hacia `UNVERSIONED` | Hacia `BASELINED` | Hacia `MIGRATING` | Hacia `UP_TO_DATE` | Hacia `ERROR` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **`UNVERSIONED`** | ❌ Bloqueado | ✅ **PERMITIDO** *(Vía Baseline)* | ❌ Bloqueado *(Ilegal)* | ❌ Bloqueado *(Ilegal)* | ❌ Bloqueado |
| **`BASELINED`** | ❌ Bloqueado | ❌ Bloqueado | ✅ **PERMITIDO** *(Deploy)* | ❌ Bloqueado *(Bypass)* | ❌ Bloqueado |
| **`MIGRATING`** | ❌ Bloqueado | ❌ Bloqueado | ❌ Bloqueado *(Reentrante)* | ✅ **PERMITIDO** *(Éxito)* | ✅ **PERMITIDO** *(Fallo)* |
| **`UP_TO_DATE`** | ❌ Bloqueado | ❌ Bloqueado | ✅ **PERMITIDO** *(Nueva versión)* | ❌ Bloqueado *(Redundante)* | ❌ Bloqueado |
| **`ERROR`** | ❌ Bloqueado | ❌ Bloqueado | ✅ **PERMITIDO** *(Reintento)* | ❌ Bloqueado *(Bypass)* | ❌ Bloqueado |

---

### 2.2. Fundamento Arquitectónico de Transiciones Bloqueadas

1. **`UNVERSIONED` $\rightarrow$ `UP_TO_DATE` (BLOQUEO CRÍTICO):**
   - *Riesgo:* Asumir que una base de datos sin auditar está lista para producción causa *Silent Failures*, anomalías de tipos de datos o tablas faltantes en tiempo de ejecución.
   - *Regla:* Una base de datos sin versión debe someterse primero a `BASELINED`.
2. **`BASELINED` $\rightarrow$ `UP_TO_DATE` (BLOQUEO DE BYPASS):**
   - *Riesgo:* Marcar `UP_TO_DATE` directamente desde `BASELINED` sin pasar por el estado de validación `MIGRATING` evade la comprobación de migraciones pendientes acumuladas en TypeORM.
3. **`MIGRATING` $\rightarrow$ `MIGRATING` (BLOQUEO DE REENTRANCIA / RACE CONDITIONS):**
   - *Riesgo:* Dos pods de un cluster ejecutando migraciones simultáneas sobreescriben estados y corrompen el catálogo DDL.
   - *Regla:* El estado `MIGRATING` actúa como candado distribuido con *lease timeout*.
4. **`ERROR` $\rightarrow$ `UP_TO_DATE` (BLOQUEO ANTI-ENMASCARAMIENTO):**
   - *Riesgo:* Ningún sistema en estado `ERROR` puede declararse en producción sin antes haber reintentado formalmente (`MIGRATING`) y verificado la resolución del fallo.

---

## 3. Protocolo de Resiliencia: Detección y Ruptura de Bloqueos Colgados (`MIGRATING Stale Locks`)

En sistemas distribuidos, un pod puede sufrir un crash (`OOMKilled`, fallo de nodo o reinicio de contenedor) mientras la base de datos permanece en `MIGRATING`. Para evitar bloqueos permanentes, se define el siguiente protocolo de **Distributed Lease con Timeout**:

```
                      [ Verificación de MIGRATING ]
                                    │
                  ¿Existe registro con status = MIGRATING?
                                  /   \
                             [No]       [Sí]
                              /           \
                 (Adquirir lock)       ¿now() > lock_lease_expires_at?
                                            /           \
                                         [No]           [Sí]
                                          /               \
                       (Abortar: Migración en curso)   (STALE LOCK DETECTADO)
                                                           │
                                            ┌──────────────┴──────────────┐
                                            │ 1. Transicionar a ERROR     │
                                            │ 2. Alertar incidente SRE    │
                                            │ 3. Permitir reintento limpio│
                                            └─────────────────────────────┘
```

- **Duración Máxima del Arriendo (Lease TTL):** Por defecto **600 segundos (10 minutos)**.
- **Acción ante Expiración:** Si `CURRENT_TIMESTAMP > lock_lease_expires_at`, el nuevo proceso promueve el registro colgado a `status = 'ERROR'` con causa `STALE_MIGRATION_LEASE_TIMEOUT` y asume el control de forma segura.

---

## 4. Implementación en PostgreSQL: Trigger de Restricción de Máquina de Estados

La integridad de las transiciones se asegura a nivel de motor de base de datos mediante un disparador (`BEFORE INSERT OR UPDATE`):

```sql
-- ============================================================================
-- FUNCIÓN DE GOBERNANZA: ENFORCEMENT DE TRANSICIONES DE ESTADO EN schema_version
-- ============================================================================

CREATE OR REPLACE FUNCTION public.fn_enforce_schema_state_transition()
RETURNS TRIGGER AS $$
DECLARE
    v_prev_status VARCHAR(30);
BEGIN
    -- Obtener el estado del registro vigente anterior
    SELECT status INTO v_prev_status
    FROM public.schema_version
    WHERE is_current = TRUE AND id <> COALESCE(NEW.id, -1)
    ORDER BY id DESC
    LIMIT 1;

    -- Si no existe versión previa vigente, el estado solo puede ser BASELINED (o UNVERSIONED)
    IF v_prev_status IS NULL THEN
        IF NEW.status NOT IN ('BASELINED', 'APPLIED', 'ACCEPTED') THEN
            RAISE EXCEPTION 'Transición ilegal: El esquema inicial debe iniciar en BASELINED, no en %', NEW.status
                USING ERRCODE = '22023';
        END IF;
        RETURN NEW;
    END IF;

    -- Validación formal de transiciones permitidas
    CASE v_prev_status
        WHEN 'BASELINED' THEN
            IF NEW.status NOT IN ('MIGRATING') THEN
                RAISE EXCEPTION 'Transición ilegal: Desde BASELINED solo se permite MIGRATING (Intento: %)', NEW.status
                    USING ERRCODE = '22023';
            END IF;

        WHEN 'MIGRATING' THEN
            IF NEW.status NOT IN ('UP_TO_DATE', 'ERROR', 'FAILED') THEN
                RAISE EXCEPTION 'Transición ilegal: Desde MIGRATING solo se permite UP_TO_DATE o ERROR (Intento: %)', NEW.status
                    USING ERRCODE = '22023';
            END IF;

        WHEN 'UP_TO_DATE' THEN
            IF NEW.status NOT IN ('MIGRATING') THEN
                RAISE EXCEPTION 'Transición ilegal: Desde UP_TO_DATE solo se permite pasar a MIGRATING (Intento: %)', NEW.status
                    USING ERRCODE = '22023';
            END IF;

        WHEN 'ERROR' THEN
            IF NEW.status NOT IN ('MIGRATING') THEN
                RAISE EXCEPTION 'Transición ilegal: Desde ERROR solo se permite reintentar hacia MIGRATING (Intento: %)', NEW.status
                    USING ERRCODE = '22023';
            END IF;

        ELSE
            -- Si el estado previo es histórico (ej. SUPERSEDED), se evalúa la coherencia de NEW.status
            NULL;
    END CASE;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Creación del trigger
DROP TRIGGER IF EXISTS trg_enforce_schema_state_transition ON public.schema_version;

CREATE TRIGGER trg_enforce_schema_state_transition
    BEFORE INSERT OR UPDATE ON public.schema_version
    FOR EACH ROW
    WHEN (NEW.is_current = TRUE)
    EXECUTE FUNCTION public.fn_enforce_schema_state_transition();
```

---

## 5. Implementación en Capa de Aplicación (TypeScript FSM Validator)

```typescript
export type SchemaState = 'UNVERSIONED' | 'BASELINED' | 'MIGRATING' | 'UP_TO_DATE' | 'ERROR';

export class SchemaStateMachine {
  private static readonly ALLOWED_TRANSITIONS: Record<SchemaState, SchemaState[]> = {
    UNVERSIONED: ['BASELINED'],
    BASELINED: ['MIGRATING'],
    MIGRATING: ['UP_TO_DATE', 'ERROR'],
    UP_TO_DATE: ['MIGRATING'],
    ERROR: ['MIGRATING'],
  };

  /**
   * Valida si un cambio de estado es legal según la arquitectura formal.
   * Lanza excepción controlada si la transición viola el ciclo de vida.
   */
  public static validateTransition(from: SchemaState, to: SchemaState): void {
    const allowed = this.ALLOWED_TRANSITIONS[from] || [];
    if (!allowed.includes(to)) {
      throw new Error(
        `[FSM_ILLEGAL_TRANSITION] Transición de estado prohibida: '${from}' -> '${to}'. ` +
        `Transiciones válidas desde '${from}': [${allowed.join(', ')}].`
      );
    }
  }

  /**
   * Determina si un lock en estado MIGRATING ha caducado por crash de pod o worker.
   */
  public static isMigrationLeaseExpired(startedAt: Date, leaseMinutes = 10): boolean {
    const now = Date.now();
    const expiresAt = new Date(startedAt).getTime() + leaseMinutes * 60 * 1000;
    return now > expiresAt;
  }
}
```
