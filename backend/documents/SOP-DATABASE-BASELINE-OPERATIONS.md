# Procedimiento Operacional Estándar (SOP): Establecimiento Seguro de Baseline de Base de Datos

**Código del Documento:** `SOP-OPS-DB-BASELINE-001`  
**Versión:** `1.0.0`  
**Área Responsable:** DevOps, Infraestructura & Backend Engineering  
**Referencia Técnica:** Tarea `BE-DB-07` / Estándar `EST-DBA-AUDIT-BASELINE-PG-001`  
**Clasificación:** Operacional Interno / Obligatorio para Despliegues  

---

## 1. Propósito y Alcance

Este manual define el procedimiento operacional estándar para auditar, certificar y registrar la versión lógica de una base de datos PostgreSQL (`schema_version`) en cualquier entorno (desarrollo, staging, QA, preproducción y producción).

Garantiza que ninguna base de datos sea marcada arbitrariamente bajo una versión lógica sin haber superado de forma determinista la verificación física de metadatos, tipos de datos, claves primarias, claves foráneas y la invariante crítica `Department → District`.

---

## 2. Instrucciones de Uso de la Herramienta CLI

La herramienta CLI reside en [`scripts/db-baseline.ts`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/scripts/db-baseline.ts) y puede ejecutarse directamente mediante `pnpm` o `npx ts-node`.

### 2.1. Opciones y Modos de Ejecución

| Parámetro / Bandera | Tipo | Valor por Defecto | Propósito Técnico |
| :--- | :---: | :---: | :--- |
| `--dry-run` | Flag | `true` | Ejecuta la auditoría completa en **modo sólo lectura**. No realiza ninguna mutación en la base de datos. |
| `--apply` | Flag | `false` | Registra formalmente la versión en la tabla `schema_version` **únicamente si el esquema supera el 100% de las validaciones canónicas**. |
| `--target-version <ver>` | String | `v1.0.0` | Especifica la versión lógica canónica que se desea auditar o registrar (ej. `v1.0.0`, `v1.1.0`). |
| `--format <formato>` | String | `console` | Define el formato de salida: `console` (con colores ANSI), `markdown` o `json`. |
| `--output <archivo>` | Path | *Opcional* | Exporta el reporte estructurado directamente al archivo especificado. |
| `--reconcile-typeorm` | Flag | `false` | Aplica la estrategia de reconciliación **BE-DB-05**, registrando en `migrations` únicamente las clases canónicas comprobadas. |
| `--help`, `-h` | Flag | - | Imprime en pantalla la ayuda con la sintaxis de uso. |

### 2.2. Comandos de Uso Frecuente

```bash
# 1. Auditoría de solo lectura (Dry-Run recomendado antes de cualquier cambio)
pnpm db:baseline -- --dry-run

# 2. Auditoría emitiendo reporte formal en Markdown para auditorías o PRs
pnpm db:baseline -- --dry-run --format markdown --output audit-report.md

# 3. Auditoría con salida JSON estructurada para integración en pipelines CI/CD
pnpm db:baseline -- --dry-run --format json

# 4. Registro formal de baseline (Aprobación definitiva post-validación)
pnpm db:baseline -- --apply --target-version v1.0.0

# 5. Registro formal con reconciliación de historial TypeORM (Estrategia BE-DB-05)
pnpm db:baseline -- --apply --target-version v1.0.0 --reconcile-typeorm
```

---

## 3. Procedimiento Paso a Paso para Despliegues en Nuevos Entornos

El siguiente flujo de trabajo es de cumplimiento mandatorio antes de conectar una nueva instancia de base de datos a los servicios backend de la aplicación:

```
[ PASO 1: Pre-requisitos y Backup ]
                 │
                 ▼
[ PASO 2: Diagnóstico Seguro (--dry-run) ]
                 │
       ¿Superó validación física?
             /         \
          [No]         [Sí]
           /             \
 [ PASO 3: Remediación ]  [ PASO 4: Aplicar Baseline (--apply) ]
           │                               │
           └────── Re-auditar ─────────────┴─► [ PASO 5: Verificación Final ]
```

---

### Paso 1: Pre-requisitos y Salvaguarda de Datos

Antes de ejecutar cualquier comando de auditoría o migración:

1. **Verificación de Variables de Entorno:**
   Asegurar que el archivo `.env` contenga las credenciales correctas del entorno objetivo:
   ```env
   DB_HOST=localhost
   DB_PORT=5432
   DB_USERNAME=postgres
   DB_PASSWORD=********
   DB_NAME=ecommerce_db
   ```
2. **Generación de Respaldo Físico / Lógico (Backup):**
   Ejecutar un `pg_dump` completo antes de cualquier intervención:
   ```bash
   # En Windows PowerShell
   pg_dump -h $env:DB_HOST -p $env:DB_PORT -U $env:DB_USERNAME -F c -b -v -f "backups/pre_baseline_$(Get-Date -Format 'yyyyMMdd_HHmmss').dump" $env:DB_NAME

   # En Linux / Bash
   pg_dump -h $DB_HOST -p $DB_PORT -U $DB_USERNAME -F c -b -v -f "backups/pre_baseline_$(date +%Y%m%d_%H%M%S).dump" $DB_NAME
   ```
3. **Verificación de Conectividad Base:**
   ```bash
   node --env-file=.env scripts/ensure-db.cjs
   ```

---

### Paso 2: Ejecución de la Validación Previa (`--dry-run`)

Ejecutar la herramienta en modo diagnóstico apuntando a la versión lógica esperada:

```bash
pnpm db:baseline -- --dry-run --target-version v1.0.0
```

#### Análisis del Resultado Obtenido:
- **Si el estado es `[ ACCEPTED ]`:**  
  Todas las tablas core, tipos `UUID`, claves foráneas y la invariante `Department → District` están presentes y válidas. Proceder directamente al **Paso 4**.
- **Si el estado es `[ PROVISIONAL ]`:**  
  La base de datos contiene toda la estructura funcional core, pero se identificó deuda técnica (ej. tablas obsoletas con prefijo `bak_`, `temp_` o `old_`). Es admisible en contingencias operativas, pero requiere generar un ticket de saneamiento.
- **Si el estado es `[ REJECTED ]`:**  
  Existen incompatibilidades bloqueantes. **Queda prohibido aplicar el baseline**. Pasar al **Paso 3**.

---

### Paso 3: Interpretación de Errores y Remediación

Si la auditoría arroja anomalías de severidad `CRITICAL` o `WARNING`, consultar la siguiente guía de interpretación:

```
+------------------------------------+---------------------------------------------------------------+
| Tipo de Anomalía                   | Causa Raíz y Acción Correctiva Requerida                      |
+------------------------------------+---------------------------------------------------------------+
| BLOCKING_INCOMPATIBILITY           | Tabla core faltante (ej. supplier_purchases).                 |
| (table:<name>)                     | -> Ejecutar migración correspondiente o script DDL canónico.  |
+------------------------------------+---------------------------------------------------------------+
| BLOCKING_INCOMPATIBILITY           | Clave foránea Department -> District inexistente o rota.      |
| (relation:districts->departments)  | -> Verificar registros huérfanos y aplicar constraint canónico|
|                                    |    FK_c9efcfefbe4be35cf65c15aa313 ON DELETE CASCADE.          |
+------------------------------------+---------------------------------------------------------------+
| BLOCKING_INCOMPATIBILITY           | Disparidad de tipos: PK esperada como UUID es bigint o int.   |
| (table:<name>.pk)                  | -> Requiere migración de normalización de tipo con USING UUID.|
+------------------------------------+---------------------------------------------------------------+
| schema_version:drift               | Se alteraron columnas/constraints tras haber registrado base. |
|                                    | -> Investigar DDL no controlado ejecutado fuera de migración. |
+------------------------------------+---------------------------------------------------------------+
| HISTORICAL_DEBT                    | Coexisten tablas residuo como bak_orders o tmp_users.         |
| (table:bak_*)                      | -> Programar purga controlada con DROP TABLE si no se usan.   |
+------------------------------------+---------------------------------------------------------------+
```

Una vez corregidas las causas de rechazo en la base de datos, **repetir el Paso 2** hasta obtener `ACCEPTED`.

---

### Paso 4: Aplicación Formal del Baseline (`--apply`)

Una vez validado el esquema con `ACCEPTED`, emitir la orden explícita de persistencia:

```bash
pnpm db:baseline -- --apply --target-version v1.0.0
```

Si el entorno proviene de una base de datos heredada donde se requiere alinear el catálogo de TypeORM bajo la estrategia **BE-DB-05**:

```bash
pnpm db:baseline -- --apply --target-version v1.0.0 --reconcile-typeorm
```

**Salida esperada en consola:**
```text
💾 Registrando versión 'v1.0.0' en 'schema_version'...
✔ Baseline registrado con éxito. (ID de registro: 1)
```

> **Nota de Idempotencia:** Si el comando se vuelve a ejecutar sobre una base ya sincronizada, el script detecta la coincidencia exacta de versión y checksum canónico, emitiendo:  
> `✔ La versión 'v1.0.0' ya se encuentra registrada con el mismo checksum canónico (ID: 1). Sin cambios redundantes.`

---

### Paso 5: Verificación Final Post-Baseline

Comprobar que el registro quedó asentado físicamente en PostgreSQL:

```sql
SELECT 
  id,
  version,
  status,
  substring(checksum for 16) || '...' AS checksum_short,
  applied_by,
  applied_at,
  execution_mode
FROM public.schema_version
ORDER BY applied_at DESC
LIMIT 5;
```

---

## 4. Mantenimiento y Coexistencia con TypeORM

### 4.1. Separación de Responsabilidades: Macro-Arquitectura vs. Micro-Migraciones

Es fundamental que los equipos de DevOps y Desarrollo comprendan que la tabla `schema_version` **no sustituye ni compite** con la tabla `migrations` de TypeORM, sino que operan en niveles complementarios:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ NIVEL DE GOBERNANZA MACRO: Tabla 'schema_version'                           │
│  - Certifica la versión lógica completa de negocio (ej. v1.0.0, v1.1.0).    │
│  - Almacena la huella SHA-256 inmutable de todo el esquema físico.          │
│  - Asegura que el entorno cumple las invariantes de arquitectura (INV-GEO). │
│  - Independiente del ORM o framework utilizado.                             │
└──────────────────────────────────────────────────┬──────────────────────────┘
                                                   │
                                                   ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ NIVEL DE TRANSICIÓN MICRO: Tabla 'migrations' (TypeORM)                     │
│  - Registra las clases individuales ejecutadas paso a paso en el código.    │
│  - Controla la secuencia temporal incremental (timestamp + className).     │
│  - Administrada exclusivamente por el CLI de TypeORM.                       │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 4.2. Estrategia de Reconciliación BE-DB-05

Cuando se despliega una base de datos preexistente o restaurada desde un dump consolidado:
1. TypeORM podría intentar re-ejecutar migraciones como `1790873923138-InitialSchema` o `1790900000000-AlignSchemaAndRelations` porque su tabla local `migrations` está vacía, provocando errores de tipo `relation already exists`.
2. Al ejecutar `pnpm db:baseline -- --apply --target-version v1.0.0 --reconcile-typeorm`, la herramienta verifica primero que el esquema físico coincide al 100% con el estado canónico y, **solo entonces**, documenta formalmente la equivalencia técnica insertando los identificadores de migración correspondientes en la tabla `migrations`.
3. Esto garantiza que las subsiguientes ejecuciones de `pnpm migration:run` reconozcan el historial sin intentar recrear objetos ya existentes.

---

## 5. Matriz de Solución de Problemas (Troubleshooting)

| Síntoma / Error en Auditoría | Diagnóstico Técnico | Procedimiento de Resolución Recomendado |
| :--- | :--- | :--- |
| **`❌ [INV-GEO-001] No existe constraint FOREIGN KEY...`** | Falta la relación referencial obligatoria entre distritos y departamentos. | 1. Verificar huérfanos: `SELECT COUNT(*) FROM districts d LEFT JOIN departments dep ON d.department_id = dep.id WHERE dep.id IS NULL;`<br>2. Si existen huérfanos, asignar un departamento válido o purgarlos.<br>3. Crear el constraint: `ALTER TABLE districts ADD CONSTRAINT "FK_c9efcfefbe4be35cf65c15aa313" FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE;` |
| **`❌ [INV-GEO-001] Mismatch de tipos físicos...`** | `departments.id` es `uuid` pero `districts.department_id` es `int` o `varchar`. | 1. Normalizar tipo de columna foránea: `ALTER TABLE districts ALTER COLUMN department_id TYPE UUID USING department_id::uuid;`<br>2. Re-ejecutar la auditoría con `--dry-run`. |
| **`[BLOQUEANTE] schema_version:drift`** | El hash SHA-256 físico de la base de datos no coincide con el hash guardado en `schema_version`. | 1. Revisar si alguien alteró tablas, columnas o índices manualmente con DDL sin control de versiones.<br>2. Si los cambios fueron legítimos y aprobados, generar la nueva migración canónica correspondiente y actualizar el baseline a la siguiente versión lógica (ej. `v1.0.1` o `v1.1.0`). |
| **`[BLOQUEANTE] Tabla core carece de PRIMARY KEY`** | Una tabla esencial (`orders`, `supplier_purchases`) fue creada sin PK explícita. | 1. Identificar columna identificadora: `ALTER TABLE <tabla> ADD PRIMARY KEY (id);`<br>2. Verificar que el campo sea `UUID` con default `uuid_generate_v4()`. |
| **`[ERROR CRÍTICO] password authentication failed`** | Credenciales de base de datos incorrectas en `.env`. | 1. Verificar `DB_USERNAME` y `DB_PASSWORD` en el archivo `.env`.<br>2. Comprobar conectividad directa mediante `psql -h <host> -U <user> -d <database>`. |
| **`[AVISO] Modo --dry-run activo. Omitiendo registro`** | Se pasó `--apply` conjuntamente con `--dry-run`. | El flag `--dry-run` toma precedencia por protección operacional. Ejecutar únicamente con `--apply` para persistir. |

---

## 6. Checklist Rápido para Operadores DevOps

- [ ] `.env` configurado y validado en el entorno de despliegue.
- [ ] Backup físico generado exitosamente (`pg_dump`).
- [ ] Ejecución de `pnpm db:baseline -- --dry-run` con resultado `[ ACCEPTED ]`.
- [ ] Verificación de Invariante `INV-GEO-001` en estado `✅ PASS`.
- [ ] Cero anomalías de tipo `BLOCKING_INCOMPATIBILITY`.
- [ ] Ejecución de `pnpm db:baseline -- --apply --target-version v1.0.0`.
- [ ] Verificación en catálogo (`SELECT * FROM schema_version`).
- [ ] Notificación de cierre de baseline en el canal de despliegue / ticket de cambio.
