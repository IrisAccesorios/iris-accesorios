# Especificación Técnica y DDL Canónico: Tabla `schema_version`
**Código del Estándar:** `EST-DBA-GOV-SCHEMA-VERSION-001`  
**Área:** Arquitectura de Base de Datos & Gobernanza PostgreSQL  
**Clasificación:** Normativa de Arquitectura de Datos  
**Versión del Documento:** `1.0.0`  
**Fecha:** Octubre 2026  

---

## 1. Propósito y Filosofía de Diseño

La tabla `schema_version` es el mecanismo canónico de gobernanza y auditoría a nivel de catálogo para certificar el estado lógico consolidado de la base de datos PostgreSQL. 

A diferencia de las tablas operativas de control de frameworks (como la tabla `migrations` de TypeORM), `schema_version` no rastrea la simple ejecución de scripts delta individuales, sino que representa y custodia la **versión lógica del producto/arquitectura (Semantic Versioning 2.0.0)**, garantizando que el esquema físico actual cumpla con los estándares de integridad, estructura canónica e invariantes de negocio.

---

## 2. Script DDL Definitivo (PostgreSQL)

El siguiente script define la estructura física definitiva, tipos, valores predeterminados, validaciones de integridad (`CHECK constraints`) y el índice de unicidad parcial para la invariante de versión vigente.

```sql
-- ============================================================================
-- ESTÁNDAR: EST-DBA-GOV-SCHEMA-VERSION-001
-- TABLA CANÓNICA DE GOBERNANZA DE ESQUEMA: schema_version
-- ============================================================================

-- 1. Creación de la tabla schema_version
CREATE TABLE IF NOT EXISTS public.schema_version (
    id              BIGSERIAL PRIMARY KEY,
    version         VARCHAR(32) NOT NULL,
    status          VARCHAR(30) NOT NULL,
    checksum        VARCHAR(64) NOT NULL,
    applied_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_current      BOOLEAN NOT NULL DEFAULT FALSE,
    executed_by     VARCHAR(120) NOT NULL,
    diagnostics     JSONB NOT NULL DEFAULT '{}'::jsonb,

    -- Validación estricta de formato SemVer (X.Y.Z con sufijos opcionales semver 2.0.0)
    CONSTRAINT chk_schema_version_semver 
        CHECK (version ~ '^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$'),

    -- Estados de gobernanza válidos
    CONSTRAINT chk_schema_version_status 
        CHECK (status IN ('PENDING', 'APPLYING', 'APPLIED', 'ACCEPTED', 'FAILED', 'ROLLBACK', 'SUPERSEDED'))
);

-- 2. Invariante de Registro Vigente: Unicidad Parcial
-- Garantiza que a nivel físico de base de datos SOLO PUEDE EXISTIR UNA FILA con is_current = TRUE simultáneamente.
CREATE UNIQUE INDEX IF NOT EXISTS idx_schema_version_current 
    ON public.schema_version (is_current) 
    WHERE is_current = TRUE;

-- 3. Índices secundarios para auditoría y trazabilidad
CREATE INDEX IF NOT EXISTS idx_schema_version_version 
    ON public.schema_version (version);

CREATE INDEX IF NOT EXISTS idx_schema_version_applied_at 
    ON public.schema_version (applied_at DESC);

CREATE INDEX IF NOT EXISTS idx_schema_version_checksum 
    ON public.schema_version (checksum);

-- 4. Comentarios de documentación en el catálogo de PostgreSQL
COMMENT ON TABLE public.schema_version IS 
    'Historial de auditoría y certificación de versiones lógicas (SemVer) del esquema de base de datos.';

COMMENT ON COLUMN public.schema_version.id IS 
    'Identificador secuencial único de la entrada de auditoría de versión.';

COMMENT ON COLUMN public.schema_version.version IS 
    'Versión lógica de la arquitectura bajo especificación SemVer 2.0.0 (ej. 1.0.0, 1.2.1).';

COMMENT ON COLUMN public.schema_version.status IS 
    'Estado de la versión: PENDING, APPLYING, APPLIED, ACCEPTED, FAILED, ROLLBACK, SUPERSEDED.';

COMMENT ON COLUMN public.schema_version.checksum IS 
    'Hash SHA-256 canónico del catálogo estructural de la base de datos auditada.';

COMMENT ON COLUMN public.schema_version.applied_at IS 
    'Timestamp con zona horaria del momento en que se registró la versión.';

COMMENT ON COLUMN public.schema_version.is_current IS 
    'Indicador booleano que certifica si esta es la versión lógica activa del entorno. Máximo una fila TRUE en toda la tabla.';

COMMENT ON COLUMN public.schema_version.executed_by IS 
    'Identidad del operador, pipeline CI/CD o proceso que ejecutó la certificación/aplicación.';

COMMENT ON COLUMN public.schema_version.diagnostics IS 
    'Cuerpo JSONB con metadatos de auditoría: chequeo de tablas core, invariantes, anomalías, métricas o error stack traces.';
```

---

## 3. Especificación Semántica de Campos

| Campo | Tipo PostgreSQL | Restricción / Default | Semántica Operativa y Propósito |
| :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL` | `PRIMARY KEY` | Secuencia incremental autogenerada que asegura un orden estricto de auditoría para cada evento de registro o transición. |
| `version` | `VARCHAR(32)` | `NOT NULL`, `CHECK (SemVer)` | Identificador de la versión lógica de la base de datos según SemVer 2.0.0 (ej. `1.0.0`, `1.2.0`, `2.0.0-rc.1`). No corresponde a un archivo puntual de migración, sino a la versión del modelo de datos de la plataforma. |
| `status` | `VARCHAR(30)` | `NOT NULL`, `CHECK (IN ...)` | Estado del ciclo de vida del baseline:<br>• `APPLIED`: Script/Baseline ejecutado.<br>• `ACCEPTED`: Auditado y 100% conforme con las invariantes canónicas.<br>• `PENDING` / `APPLYING`: En curso de aplicación transaccional.<br>• `FAILED`: Fallo en auditoría o aplicación.<br>• `ROLLBACK`: Reversión explícita.<br>• `SUPERSEDED`: Reemplazado formalmente por una versión posterior. |
| `checksum` | `VARCHAR(64)` | `NOT NULL` | Hash SHA-256 criptográfico canónico generado a partir de la topología física de tablas, columnas, tipos de datos y claves foráneas existentes en la base de datos. Garantiza la detección inmediata de *schema drift*. |
| `applied_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Marca temporal inmutable del momento exacto del registro, con información explícita de huso horario (`TIMESTAMPTZ`). |
| `is_current` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Flag de vigencia. Representa qué versión gobierna actualmente el entorno. Sometido a restricción de índice único parcial. |
| `executed_by` | `VARCHAR(120)` | `NOT NULL` | Huella de autoría y auditoría (ej. `github-actions@runner-04`, `nilderson@workstation`, `cli-baseline-engine`). |
| `diagnostics` | `JSONB` | `NOT NULL DEFAULT '{}'::jsonb` | Metadatos enriquecidos de observabilidad: conteo de tablas encontradas, resultado detallado de invariantes de negocio (ej. `Department -> District`), anomalías no bloqueantes, o payload de errores en caso de `status = 'FAILED'`. |

---

## 4. Modelo de Almacenamiento e Invariante de Registro Vigente

### 4.1. Modelo Append-Only con Historial Completo de Auditoría
La tabla `schema_version` está diseñada bajo el patrón de **bitácora de auditoría histórica inmutable**:
- **Prohibido el borrado (`DELETE`)**: Ninguna versión previa se elimina. Esto permite reconstruir la línea de tiempo completa de evoluciones arquitectónicas de la base de datos.
- **Transición por Inserción**: Al ascender a una nueva versión, se crea una nueva tupla para preservar el historial de cuándo y por qué fue introducida cada versión.

### 4.2. Invariante de Unicidad Parcial (`idx_schema_version_current`)
PostgreSQL implementa índices únicos parciales evaluados sobre el predicado booleano:
```sql
CREATE UNIQUE INDEX idx_schema_version_current 
ON public.schema_version (is_current) 
WHERE is_current = TRUE;
```

#### Fundamento Matemático y Físico de Integridad
1. **Condición de Indexación**: El índice B-Tree indexa única y exclusivamente aquellas filas donde `is_current = TRUE`. Todas las filas con `is_current = FALSE` son omitidas del árbol del índice.
2. **Colisión de Unicidad Inevitable**: Dado que todas las tuplas que cumplen el predicado contienen idéntico valor en la columna indexada (`TRUE`), si una transacción intenta insertar una segunda fila con `is_current = TRUE` o actualizar una existente a `TRUE` mientras ya existe otra, el motor de PostgreSQL detectará un duplicado exacto de clave indexada y abortará la operación de inmediato con:
   ```
   ERROR: duplicate key value violates unique constraint "idx_schema_version_current"
   DETAIL: Key (is_current)=(t) already exists.
   SQLSTATE: 23505 (unique_violation)
   ```
3. **Imposibilidad Física de Ambigüedad**: Es matemáticamente y físicamente imposible que existan dos versiones vigentes simultáneas, eliminando cualquier condición de carrera (*race condition*) entre múltiples pods, runners de CI/CD o ingenieros concurrentes.

### 4.3. Protocolo Transaccional Atómico de Transición de Versión

Para promover una nueva versión al estado vigente (`is_current = TRUE`), se debe ejecutar la siguiente transacción atómica:

```sql
BEGIN;

-- Paso 1: Desactivar la versión vigente previa (si existe)
UPDATE public.schema_version
SET is_current = FALSE,
    status = CASE WHEN status = 'ACCEPTED' THEN 'SUPERSEDED' ELSE status END
WHERE is_current = TRUE;

-- Paso 2: Registrar la nueva versión certificada como vigente
INSERT INTO public.schema_version (
    version,
    status,
    checksum,
    applied_at,
    is_current,
    executed_by,
    diagnostics
) VALUES (
    '1.2.0',
    'ACCEPTED',
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    CURRENT_TIMESTAMP,
    TRUE,
    'deploy-pipeline@github-runner',
    jsonb_build_object(
        'reason', 'Promoción de release v1.2.0 con soporte a clientes guest',
        'invariants_evaluated', 8,
        'anomalies_detected', 0
    )
);

COMMIT;
```

---

## 5. Reglas de Versión Lógica SemVer para Esquemas de Base de Datos

Las versiones lógicas registradas en `schema_version.version` siguen estrictamente las directrices de **SemVer 2.0.0 (`MAJOR.MINOR.PATCH`)** aplicadas a esquemas relacionales:

```
     v [ MAJOR ] . [ MINOR ] . [ PATCH ]
          │             │           │
          │             │           └── Optimizaciones sin alteración de datos/contratos
          │             └────────────── Cambios aditivos compatibles hacia atrás
          └──────────────────────────── Cambios breaking / destructivos
```

### 5.1. Versión MAJOR (`X.0.0`)
Incrementa cuando se introducen **cambios incompatibles hacia atrás (Breaking Changes)** que requieren intervención de código consumidor, reescritura de queries o migración destructiva de datos.
- **Criterios de Activación:**
  1. Eliminación (`DROP TABLE`, `DROP COLUMN`) de tablas o columnas existentes en uso por la aplicación.
  2. Modificación incompatible de tipos de datos (ej. cambiar una columna de `VARCHAR` a `INTEGER`, o reducir la longitud máxima de una cadena).
  3. Adición de restricciones `NOT NULL` sobre columnas existentes sin un valor `DEFAULT` previo que asegure retrocompatibilidad.
  4. Renombrado de tablas o columnas que rompe los contratos de las entidades vigentes.
  5. Reestructuración radical de claves primarias o particionado de tablas nucleares.

### 5.2. Versión MINOR (`x.Y.0`)
Incrementa cuando se agrega **nueva funcionalidad o estructura plenamente compatible hacia atrás**.
- **Criterios de Activación:**
  1. Creación de nuevas tablas de dominio (ej. `guest_customers`, `supplier_purchases`).
  2. Adición de nuevas columnas con valor `DEFAULT` o que admitan valores nulos (`NULLABLE`).
  3. Adición de claves foráneas (`FOREIGN KEY`) entre tablas cuando los datos existentes ya cumplen la integridad referencial.
  4. Creación de nuevas vistas (`VIEW`), funciones o procedimientos almacenados aditivos.
  5. Extensión de tipos `ENUM` con nuevos valores permitidos sin alterar los existentes.

### 5.3. Versión PATCH (`x.y.Z`)
Incrementa ante **correcciones operativas, ajustes de rendimiento o ajustes de constraints** que no alteran el modelo conceptual ni los contratos de API/datos.
- **Criterios de Activación:**
  1. Creación, eliminación o redefinición de índices (`CREATE INDEX CONCURRENTLY`, índices parciales, etc.) para optimizar tiempo de respuesta.
  2. Corrección o refinamiento de restricciones `CHECK` para restringir datos inválidos que ya eran considerados anomalías.
  3. Actualización de comentarios en tablas o columnas (`COMMENT ON`).
  4. Optimización interna de funciones o triggers que no altere los parámetros de entrada/salida ni el comportamiento contractual.

---

## 6. Declaración de Invariante de Desacople respecto a TypeORM `migrations`

### 6.1. Matriz de Responsabilidad Arquitectónica

```
┌────────────────────────────────────────────────────────────────────────┐
│                        BASE DE DATOS POSTGRESQL                        │
├───────────────────────────────────┬────────────────────────────────────┤
│      CAPA PROCEDURAL (ORM)        │      CAPA DECLARATIVA (DBA)        │
│        public.migrations          │       public.schema_version        │
├───────────────────────────────────┼────────────────────────────────────┤
│ • Gestionada por TypeORM CLI      │ • Gestionada por CLI / DBA Engine  │
│ • Granularidad por archivo delta  │ • Granularidad por versión SemVer  │
│ • "1790873923138-InitialSchema"   │ • "v1.0.0" (Catálogo Certificado)  │
│ • Control de scripts ejecutados   │ • Integridad, Checksum, Auditoría  │
└───────────────────────────────────┴────────────────────────────────────┘
```

### 6.2. Reglas Formales de Desacople e Inmutabilidad Operacional

1. **Autonomía Operativa Absoluta**:
   - `schema_version` y `migrations` coexisten de manera armónica en el esquema de la base de datos sin dependencias de claves foráneas ni acoplamientos de triggers entre sí.
   - TypeORM no tiene conocimiento de la existencia de `schema_version` y continuará operando sus comandos estándar (`pnpm typeorm migration:run`, `migration:revert`) sin interferencias.

2. **Prohibición de Mutación Destructiva Cruzada**:
   - Las herramientas de gobernanza, auditoría o baseline de `schema_version` **NUNCA DEBERÁN** ejecutar sentencias de borrado masivo (`DELETE`, `TRUNCATE` o `DROP TABLE`) sobre la tabla `migrations` de TypeORM.
   - Cualquier reconciliación de `migrations` (ej. estrategia `BE-DB-05`) se efectúa en modo estrictamente aditivo (insertando metadatos para evitar re-ejecuciones innecesarias en bases preexistentes), salvaguardando la integridad histórica de TypeORM.

3. **Separación de Semántica de Estado**:
   - Una migración individual en `migrations` representa un paso imperativo en el tiempo.
   - Un registro en `schema_version` representa una certificación declarativa de que el esquema actual cumple formalmente una versión SemVer de la arquitectura empresarial.
   - La tabla `schema_version` sobrevive y es independiente del framework ORM utilizado por el backend, protegiendo la soberanía arquitectónica de la base de datos ante eventuales migraciones de framework (ej. TypeORM a Prisma, Kysely o SQL puro).
