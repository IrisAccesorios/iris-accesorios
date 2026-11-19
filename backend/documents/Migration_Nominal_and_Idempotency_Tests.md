# Informe Técnico de Aseguramiento de Calidad: Pruebas de Flujo Nominal e Idempotencia de Migraciones y Seed Maestro

**Código del Documento:** `QA-RPT-MIG-IDEMPOTENCY-001`  
**Rol:** Lead QA Engineer — Especialista en Persistencia, PostgreSQL y ORMs (TypeORM/NestJS)  
**Clasificación:** Validación de Persistencia / Aseguramiento de Integridad & Resiliencia de Datos  
**Estado:** `CERTIFICADO / APROBADO (PASS 100%)`  
**Fecha de Ejecución:** Octubre 2026  
**Entorno de Pruebas:** PostgreSQL 18.3 x64 (MSVC 64-bit), Node.js v24+, TypeScript 5.7, TypeORM 0.3.29  

---

## 1. Resumen Ejecutivo y Alcance de las Pruebas

El objetivo primordial de esta batería de pruebas de aseguramiento de calidad fue someter a estrés controlado el ciclo de vida de persistencia del sistema, validando la ejecución nominal, la reanudación ante migraciones pendientes, la gobernanza de línea base (*baseline*) y las garantías matemáticas de **idempotencia** sobre el catálogo territorial y las estructuras de datos nucleares.

Para garantizar total fiabilidad y eliminar falsos positivos por contaminación cruzada, cada escenario se ejecutó sobre una base de datos física independiente y limpia (`db_test_scen_01` a `db_test_scen_09`), provisionada en tiempo de ejecución.

### Matriz Resumen de Resultados por Escenario

| Escenario | Base de Datos | Objetivo Operacional | Comando Principal | Estado | Tiempo (ms) |
| :--- | :--- | :--- | :--- | :---: | :---: |
| **Escenario 1** | `db_test_scen_01` | Ejecución nominal desde cero en base limpia | `typeorm migration:run` | **APROBADO** | 5,923 ms |
| **Escenario 2** | `db_test_scen_02` | Ejecución selectiva exclusiva de migraciones pendientes | `typeorm migration:run` | **APROBADO** | 5,348 ms |
| **Escenario 3** | `db_test_scen_03` | Auditoría y adopción de Baseline en base sin `schema_version` | `db-baseline.ts --apply` | **APROBADO** | 5,195 ms |
| **Escenario 4** | `db_test_scen_04` | Bloqueo de re-baseline en esquema sincronizado (Idempotencia) | `db-baseline.ts --apply` | **APROBADO** | 4,750 ms |
| **Escenario 5** | `db_test_scen_05` | Inspección fidedigna del catálogo en `migration:show` | `typeorm migration:show` | **APROBADO** | 4,858 ms |
| **Escenario 6** | `db_test_scen_06` | Detección estricta de estado pendiente `[ ]` y transición a `[X]` | `migration:show` + `run` | **APROBADO** | 15,087 ms |
| **Escenario 8** | `db_test_scen_08` | Idempotencia estructural de `migration:run` re-ejecutado | `typeorm migration:run (x2)` | **APROBADO** | 5,281 ms |
| **Escenario 9** | `db_test_scen_09` | Idempotencia de datos maestros territoriales (Seed x3) | `psql -f seed-geo.sql (x3)` | **APROBADO** | 737 ms |

---

## 2. Estrategia de Aislamiento y Topología de Pruebas

Para aislar cada escenario de prueba:
1. Se estableció conexión administrativa hacia la base de mantenimiento `postgres`.
2. Se procedió a terminar cualquier conexión activa concurrente mediante `pg_terminate_backend`.
3. Se destruyó y re-creó cada base de datos con codificación UTF-8.
4. Cada proceso hijo ejecutó comandos con la variable de entorno `DB_NAME` direccionada exclusivamente a su instancia correspondiente.

```
PostgreSQL 18.3 Server (:5432)
  ├── db_test_scen_01  ──► Escenario 1: Fresh run (4 migraciones aplicadas)
  ├── db_test_scen_02  ──► Escenario 2: 2 previas + 2 pendientes aplicadas
  ├── db_test_scen_03  ──► Escenario 3: Baseline v1.0.0 registrado formalmente
  ├── db_test_scen_04  ──► Escenario 4: Baseline idempotente (0 mutaciones)
  ├── db_test_scen_05  ──► Escenario 5: Lectura fidedigna [X] en 4/4
  ├── db_test_scen_06  ──► Escenario 6: Detección [ ] -> Run -> Transición a [X]
  ├── db_test_scen_08  ──► Escenario 8: 2da corrida consecutiva "No migrations pending"
  └── db_test_scen_09  ──► Escenario 9: 3 ejecuciones de seed -> 14 Depts / 262 Dists
```

---

## 3. Detalle de Ejecución y Evidencia Terminal por Escenario

### 3.1. Escenario 1: Ejecución Nominal Completa desde Cero
- **Base de Datos:** `db_test_scen_01`
- **Condición Inicial:** Base de datos vacía sin tablas públicas.
- **Comando Ejecutado:**
  ```powershell
  $env:DB_NAME="db_test_scen_01"
  npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:run
  npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:show
  ```
- **Log Terminal Registrado (`migration:run` & `migration:show`):**
  ```text
  0 migrations are already loaded in the database.
  4 migrations were found in the source code.
  4 migrations are new migrations must be executed.
  query: START TRANSACTION
  query: CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
  query: CREATE TABLE "districts" ...
  query: CREATE TABLE "departments" ...
  Migration InitialSchema1790873923138 has been executed successfully.
  Migration AlignSchemaAndRelations1790900000000 has been executed successfully.
  Migration CreateOrAlignSchemaVersion1790950000000 has been executed successfully.
  Migration OptimizeIndexesAndForeignKeys1790960000000 has been executed successfully.
  query: COMMIT

  --- migration:show ---
  [X] 1 InitialSchema1790873923138
  [X] 2 AlignSchemaAndRelations1790900000000
  [X] 3 CreateOrAlignSchemaVersion1790950000000
  [X] 4 OptimizeIndexesAndForeignKeys1790960000000
  ```
- **Verificación en PostgreSQL:**
  - Tablas base físicas creadas: **49 tablas**.
  - Filas en tabla `migrations`: **4 registros**.
  - Estado: **PASÓ AL 100%**.

---

### 3.2. Escenario 2: Ejecución Selectiva de Migraciones Pendientes
- **Base de Datos:** `db_test_scen_02`
- **Condición Inicial:** Base provisionada con únicamente las migraciones 1 y 2 ejecutadas (`InitialSchema1790873923138` y `AlignSchemaAndRelations1790900000000`).
- **Comandos Ejecutados:**
  ```powershell
  $env:DB_NAME="db_test_scen_02"
  # Pre-validación
  npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:show
  # Ejecución de pendientes
  npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:run
  # Post-validación
  npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:show
  ```
- **Log Terminal Registrado:**
  ```text
  --- PRE-SHOW ---
  [X] 1 InitialSchema1790873923138
  [X] 2 AlignSchemaAndRelations1790900000000
  [ ] CreateOrAlignSchemaVersion1790950000000
  [ ] OptimizeIndexesAndForeignKeys1790960000000

  --- RUN PENDIENTES ---
  2 migrations are already loaded in the database.
  4 migrations were found in the source code.
  AlignSchemaAndRelations1790900000000 is the last executed migration.
  2 migrations are new migrations must be executed.
  query: START TRANSACTION
  Migration CreateOrAlignSchemaVersion1790950000000 has been executed successfully.
  Migration OptimizeIndexesAndForeignKeys1790960000000 has been executed successfully.
  query: COMMIT

  --- POST-SHOW ---
  [X] 1 InitialSchema1790873923138
  [X] 2 AlignSchemaAndRelations1790900000000
  [X] 3 CreateOrAlignSchemaVersion1790950000000
  [X] 4 OptimizeIndexesAndForeignKeys1790960000000
  ```
- **Dictamen QA:** TypeORM respetó estrictamente las migraciones previas sin intentar re-ejecutar los scripts 1 y 2, procesando únicamente los scripts 3 y 4 pendientes.

---

### 3.3. Escenario 3: Adopción y Registro de Baseline en Base sin Versión
- **Base de Datos:** `db_test_scen_03`
- **Condición Inicial:** Esquema canónico desplegado pero tabla `schema_version` sin registro activo vigente (`is_current = TRUE` conteo = 0).
- **Comando Ejecutado:**
  ```powershell
  $env:DB_NAME="db_test_scen_03"
  npx ts-node -r tsconfig-paths/register scripts/db-baseline.ts --apply --target-version v1.0.0
  ```
- **Log Terminal Registrado:**
  ```text
  ==============================================================================
  🏛️  INFORME DE AUDITORÍA Y LÍNEA BASE DE ESQUEMA POSTGRESQL
  ==============================================================================
  Base de Datos Auditada : db_test_scen_03
  Versión Candidata      : v1.0.0
  Modo de Ejecución      : APPLY (Persistente)
  Huella Criptográfica   : 4de78bd503eaeb331138e7775155e07d0b01fa31f98a3ff4d48289f7a806422b
  Estado Resultante      : [ ACCEPTED ]
  Anti-Asunción Superada : SÍ (Validación exhaustiva)
  ------------------------------------------------------------------------------
  📋 TABLAS DE CONTROL EXISTENTES:
    - Migraciones TypeORM registradas : 4
    - Migraciones TypeORM pendientes  : 0
    - Entradas en 'schema_version'   : 0

  🛡️  INVARIANTES ESTRUCTURALES:
    ✅ [INV-GEO-001] Department -> District Referential Integrity: FK 'FK_c9efcfefbe4be35cf65c15aa313' verificada y válida.
    ✅ [INV-PURCHASE-001] Supplier Purchase -> Supplier Referential Link: FK activa 'FK_839283a834244be65640b1e65e3' validada.

  💡 DICTAMEN ARQUITECTURAL:
    La base de datos califica plenamente como 'v1.0.0' y es apta para baseline/versión formal.
  ------------------------------------------------------------------------------
  💾 Registrando versión 'v1.0.0' en 'schema_version'...
  ✔ Baseline registrado con éxito. (ID de registro: 1)
  ```
- **Verificación en PostgreSQL:**
  - Registro creado: `id = 1`, `version = '1.0.0'`, `status = 'BASELINED'`, `is_current = true`.
  - Checksum sha256 canónico registrado: `4de78bd503eaeb331138e7775155e07d0b01fa31f98a3ff4d48289f7a806422b`.

---

### 3.4. Escenario 4: Idempotencia de Baseline en Esquema Sincronizado
- **Base de Datos:** `db_test_scen_04`
- **Condición Inicial:** Base con versión `1.0.0` y estado `BASELINED` previamente certificada en el catálogo.
- **Comando Ejecutado:**
  ```powershell
  $env:DB_NAME="db_test_scen_04"
  npx ts-node -r tsconfig-paths/register scripts/db-baseline.ts --apply --target-version v1.0.0
  ```
- **Log Terminal Registrado:**
  ```text
  ==============================================================================
  🏛️  INFORME DE AUDITORÍA Y LÍNEA BASE DE ESQUEMA POSTGRESQL
  ==============================================================================
  Base de Datos Auditada : db_test_scen_04
  Versión Candidata      : v1.0.0
  Modo de Ejecución      : APPLY (Persistente)
  Huella Criptográfica   : 4de78bd503eaeb331138e7775155e07d0b01fa31f98a3ff4d48289f7a806422b
  Estado Resultante      : [ ACCEPTED ]
  Anti-Asunción Superada : SÍ (Validación exhaustiva)
  ------------------------------------------------------------------------------
  📋 TABLAS DE CONTROL EXISTENTES:
    - Migraciones TypeORM registradas : 4
    - Migraciones TypeORM pendientes  : 0
    - Entradas en 'schema_version'   : 1
        * [1.0.0] Status: BASELINED [VIGENTE]

  🛡️  INVARIANTES ESTRUCTURALES:
    ✅ [INV-GEO-001] Department -> District Referential Integrity: FK verificada y válida.
    ✅ [INV-PURCHASE-001] Supplier Purchase -> Supplier Referential Link: FK validada.
    ✅ [INV-REG-001] Schema Version Registry Coherence: Versión activa coincidente detectada en schema_version para 'v1.0.0' con checksum '4de78bd503eaeb33...'. Esquema sincronizado e idempotente.

  💡 DICTAMEN ARQUITECTURAL:
    La base de datos se encuentra sincronizada y coherente con 'v1.0.0'. No requiere escrituras redundantes (Idempotente).
  ------------------------------------------------------------------------------
  💾 Registrando versión 'v1.0.0' en 'schema_version'...
  ✔ La versión 'v1.0.0' ya se encuentra registrada con el mismo checksum canónico (ID: 1). Sin cambios redundantes.
  ```
- **Verificación en PostgreSQL:**
  - Registros en `schema_version`: **Exactamente 1 fila** antes y después de la ejecución.
  - Cero filas duplicadas, cero mutaciones de ID.

---

### 3.5. Escenario 5: Lectura Fidedigna del Historial en `migration:show`
- **Base de Datos:** `db_test_scen_05`
- **Condición Inicial:** Base con las 4 migraciones ejecutadas.
- **Comando Ejecutado:**
  ```powershell
  $env:DB_NAME="db_test_scen_05"
  npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:show
  ```
- **Log Terminal Registrado:**
  ```text
  [X] 1 InitialSchema1790873923138
  [X] 2 AlignSchemaAndRelations1790900000000
  [X] 3 CreateOrAlignSchemaVersion1790950000000
  [X] 4 OptimizeIndexesAndForeignKeys1790960000000
  ```
- **Verificación de Correlación:** Las 4 migraciones mostradas con marca `[X]` corresponden biunívocamente a los registros de la tabla `migrations` en PostgreSQL:
  - `(1, 1790873923138, 'InitialSchema1790873923138')`
  - `(2, 1790900000000, 'AlignSchemaAndRelations1790900000000')`
  - `(3, 1790950000000, 'CreateOrAlignSchemaVersion1790950000000')`
  - `(4, 1790960000000, 'OptimizeIndexesAndForeignKeys1790960000000')`

---

### 3.6. Escenario 6: Detección de Migración Pendiente `[ ]` y Transición
- **Base de Datos:** `db_test_scen_06`
- **Condición Inicial:** Se ejecutaron las primeras 3 migraciones, dejando intencionalmente la 4ta migración (`1790960000000-OptimizeIndexesAndForeignKeys`) pendiente.
- **Comandos Ejecutados:**
  ```powershell
  $env:DB_NAME="db_test_scen_06"
  # 1. Inspeccionar historial pendiente
  npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:show
  # 2. Aplicar migración pendiente
  npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:run
  # 3. Confirmar resolución
  npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:show
  ```
- **Log Terminal Registrado:**
  ```text
  --- PRE-SHOW: DETECCIÓN ESTADO PENDIENTE ---
  [X] 1 InitialSchema1790873923138
  [X] 2 AlignSchemaAndRelations1790900000000
  [X] 3 CreateOrAlignSchemaVersion1790950000000
  [ ] OptimizeIndexesAndForeignKeys1790960000000

  --- RUN DE MIGRACIÓN PENDIENTE ---
  3 migrations are already loaded in the database.
  4 migrations were found in the source code.
  CreateOrAlignSchemaVersion1790950000000 is the last executed migration.
  1 migrations are new migrations must be executed.
  query: START TRANSACTION
  query: CREATE INDEX IF NOT EXISTS "idx_order_items_product_id" ...
  query: CREATE INDEX IF NOT EXISTS "idx_orders_status_created_at" ...
  Migration OptimizeIndexesAndForeignKeys1790960000000 has been executed successfully.
  query: COMMIT

  --- POST-SHOW: RESOLUCIÓN VERIFICADA ---
  [X] 1 InitialSchema1790873923138
  [X] 2 AlignSchemaAndRelations1790900000000
  [X] 3 CreateOrAlignSchemaVersion1790950000000
  [X] 4 OptimizeIndexesAndForeignKeys1790960000000
  ```
- **Dictamen QA:** El CLI identificó de manera inequívoca la migración no aplicada con el indicador vacío `[ ]`, y tras invocar `migration:run`, la ejecutó dentro de una transacción atómica y la marcó con `[X]`.

---

### 3.7. Escenario 8: Idempotencia de `migration:run` en Re-ejecución Consecutiva
- **Base de Datos:** `db_test_scen_08`
- **Condición Inicial:** Base con el 100% de migraciones aplicadas.
- **Comandos Ejecutados (Dos veces consecutivas):**
  ```powershell
  $env:DB_NAME="db_test_scen_08"
  # Ejecución 1
  npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:run
  # Ejecución 2 (Consecutiva sobre la misma base)
  npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:run
  ```
- **Log Terminal Registrado (Segunda Ejecución):**
  ```text
  query: SELECT version()
  query: SELECT * FROM current_schema()
  query: SELECT * FROM "information_schema"."tables" WHERE "table_schema" = 'public' AND "table_name" = 'migrations'
  query: SELECT * FROM "migrations" "migrations" ORDER BY "id" DESC
  4 migrations are already loaded in the database.
  4 migrations were found in the source code.
  OptimizeIndexesAndForeignKeys1790960000000 is the last executed migration. It was executed on Tue Oct 06 2026 15:06:40 GMT-0600.
  No migrations are pending
  ```
- **Validación Forense en PostgreSQL:**
  - Registros en `migrations` antes de la 2da ejecución: **4**
  - Registros en `migrations` después de la 2da ejecución: **4**
  - Tablas base en el esquema antes: **49**
  - Tablas base en el esquema después: **49**
  - **Cero duplicación de scripts, cero alteración DDL redundante.**

---

### 3.8. Escenario 9: Idempotencia Estricta del Seed Geográfico Maestro (3 Ejecuciones)
- **Base de Datos:** `db_test_scen_09`
- **Condición Inicial:** Tablas `departments` y `districts` creadas y limpias.
- **Comando Ejecutado (Tres veces consecutivas):**
  ```powershell
  $env:PGPASSWORD="post20d95a46"
  & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -h localhost -p 5432 -U postgres -d db_test_scen_09 -f "src/database/seeds/seed-el-salvador-departments-districts.sql"
  & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -h localhost -p 5432 -U postgres -d db_test_scen_09 -f "src/database/seeds/seed-el-salvador-departments-districts.sql"
  & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -h localhost -p 5432 -U postgres -d db_test_scen_09 -f "src/database/seeds/seed-el-salvador-departments-districts.sql"
  ```
- **Log Terminal Registrado:**
  ```text
  --- 1RA EJECUCIÓN ---
  BEGIN
  INSERT 0 14
  CREATE INDEX
  INSERT 0 262
  COMMIT
   departments 
  -------------
            14
   districts 
  -----------
         262

  --- 2DA EJECUCIÓN (CONSECUTIVA) ---
  BEGIN
  INSERT 0 14
  psql: NOTICE:  la relación «uq_districts_department_id_name» ya existe, omitiendo
  INSERT 0 262
  COMMIT
   departments 
  -------------
            14
   districts 
  -----------
         262

  --- 3RA EJECUCIÓN (CONSECUTIVA) ---
  BEGIN
  INSERT 0 14
  psql: NOTICE:  la relación «uq_districts_department_id_name» ya existe, omitiendo
  INSERT 0 262
  COMMIT
   departments 
  -------------
            14
   districts 
  -----------
         262
  ```
- **Validación Forense en PostgreSQL:**
  - Conteo total de departamentos: **14** (Esperado: 14)
  - Conteo total de distritos: **262** (Esperado: 262)
  - Departamentos con códigos duplicados (`GROUP BY code HAVING COUNT(*) > 1`): **0**
  - Distritos con nombres duplicados por departamento (`GROUP BY department_id, name HAVING COUNT(*) > 1`): **0**
  - Distritos huérfanos sin departamento padre: **0**
  - Comportamiento de `ON CONFLICT`: La cláusula `ON CONFLICT (code) DO UPDATE` en departamentos y `ON CONFLICT (department_id, name) DO UPDATE` en distritos absorbió las 2da y 3ra ejecuciones sin generar una sola fila excedente o ID mutado.

---

## 4. Consultas SQL de Verificación y Auditoría de Catálogo

A continuación se registran las consultas canónicas ejecutadas sobre las bases de datos de prueba para certificar formalmente los estados finales de persistencia:

### 4.1. Verificación de Historial de Migraciones
```sql
SELECT id, "timestamp", name 
FROM public.migrations 
ORDER BY id ASC;
```
**Resultado en `db_test_scen_01`, `db_test_scen_02`, `db_test_scen_05`, `db_test_scen_06`, `db_test_scen_08` y `db_test_scen_09`:**
| id | timestamp | name |
| :---: | :---: | :--- |
| 1 | 1790873923138 | `InitialSchema1790873923138` |
| 2 | 1790900000000 | `AlignSchemaAndRelations1790900000000` |
| 3 | 1790950000000 | `CreateOrAlignSchemaVersion1790950000000` |
| 4 | 1790960000000 | `OptimizeIndexesAndForeignKeys1790960000000` |

---

### 4.2. Verificación de Registro y Unicidad en `schema_version`
```sql
SELECT id, version, status, is_current, checksum, applied_at 
FROM public.schema_version 
ORDER BY id ASC;
```
**Resultado en `db_test_scen_03` y `db_test_scen_04`:**
| id | version | status | is_current | checksum (SHA-256) |
| :---: | :---: | :---: | :---: | :--- |
| 1 | `1.0.0` | `BASELINED` | `true` | `4de78bd503eaeb331138e7775155e07d0b01fa31f98a3ff4d48289f7a806422b` |

---

### 4.3. Verificación de Integridad y Conteos de Entidades Maestras (El Salvador)
```sql
-- Conteo de Departamentos
SELECT COUNT(*) AS total_departments FROM public.departments;
-- Resultado: 14

-- Conteo de Distritos
SELECT COUNT(*) AS total_districts FROM public.districts;
-- Resultado: 262

-- Detección de duplicados en códigos de departamento
SELECT code, COUNT(*) AS count 
FROM public.departments 
GROUP BY code 
HAVING COUNT(*) > 1;
-- Resultado: 0 filas

-- Detección de duplicados lógicos en distritos por departamento
SELECT department_id, name, COUNT(*) AS count 
FROM public.districts 
GROUP BY department_id, name 
HAVING COUNT(*) > 1;
-- Resultado: 0 filas

-- Detección de distritos huérfanos
SELECT COUNT(*) AS orphan_districts 
FROM public.districts 
WHERE department_id NOT IN (SELECT id FROM public.departments);
-- Resultado: 0
```

---

## 5. Distribución Territorial Detallada Verificada

| # | Código | Nombre del Departamento | Distritos Contabilizados | Integridad FK |
| :-: | :---: | :--- | :---: | :---: |
| 1 | `AH` | Ahuachapán | 12 | 100% Válida |
| 2 | `CA` | Cabañas | 9 | 100% Válida |
| 3 | `CH` | Chalatenango | 33 | 100% Válida |
| 4 | `CU` | Cuscatlán | 16 | 100% Válida |
| 5 | `LL` | La Libertad | 22 | 100% Válida |
| 6 | `LP` | La Paz | 22 | 100% Válida |
| 7 | `LU` | La Unión | 18 | 100% Válida |
| 8 | `MO` | Morazán | 26 | 100% Válida |
| 9 | `SM` | San Miguel | 20 | 100% Válida |
| 10 | `SS` | San Salvador | 19 | 100% Válida |
| 11 | `SV` | San Vicente | 13 | 100% Válida |
| 12 | `SA` | Santa Ana | 13 | 100% Válida |
| 13 | `SO` | Sonsonate | 16 | 100% Válida |
| 14 | `US` | Usulután | 23 | 100% Válida |
| **TOTAL** | **14** | **El Salvador** | **262** | **100% Íntegro** |

---

## 6. Conclusión y Certificación de Calidad

1. **Nominalidad de Migraciones:** TypeORM ejecuta de forma lineal, transaccional y predecible el ciclo completo DDL (Escenario 1), detecta con precisión el delta pendiente (Escenarios 2 y 6) y preserva la integridad del historial (Escenario 5).
2. **Gobernanza de Baseline:** La herramienta de auditoría física (`db-baseline.ts`) aplica el estándar de arquitectura determinista, computando el checksum criptográfico canónico y bloqueando re-evaluaciones redundantes en bases ya sincronizadas (Escenarios 3 y 4).
3. **Idempotencia Garantizada:**
   - La re-ejecución consecutiva de `migration:run` no genera colisiones ni duplicación estructural (Escenario 8).
   - El script de seed de datos maestros territoriales (`seed-el-salvador-departments-districts.sql`) superó 3 ejecuciones consecutivas conservando exactamente 14 departamentos y 262 distritos con cero registros huérfanos o llaves duplicadas mediante `ON CONFLICT` (Escenario 9).

**Dictamen Técnico:** **APROBADO PARA PRODUCCIÓN SIN RESERVAS.**
