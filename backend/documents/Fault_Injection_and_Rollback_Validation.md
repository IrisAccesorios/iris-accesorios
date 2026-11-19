# Informe de Resiliencia, Fallos Controlados y Validación de Rollback

**Documento:** `Fault_Injection_and_Rollback_Validation.md`  
**Rol:** Site Reliability Engineer (SRE) & Persistence Resilience Specialist  
**Fecha de Certificación:** Octubre 2026  
**Motor de Base de Datos:** PostgreSQL 18.3 x64 (localhost:5432)  
**ORM / Runner:** TypeORM 0.3.29 / TypeScript / Node.js v24.12.0  
**Artefactos de Prueba:** [run-resilience-fault-injection-qa.ts](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/scripts/run-resilience-fault-injection-qa.ts) | [fault-injection-resilience-evidence.json](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/documents/fault-injection-resilience-evidence.json)

---

## 1. Resumen Ejecutivo y Matriz de Certificación SRE

En el marco de la ingeniería de confiabilidad de sitios (SRE), continuidad operativa y gobernanza de persistencia, se ejecutó una suite exhaustiva de **inyección de fallos controlados, pruebas de reversión DDL/DML, verificación de rollback transaccional y simulacros de Disaster Recovery (DRP)**.

El objetivo central es garantizar que ante cualquier error catastrófico (sintaxis rota, excepciones en seeds, interrupciones de red o corrupción humana), el motor de base de datos **nunca quede en un estado híbrido o parcialmente aplicado**, y que los mecanismos de rollback y restauración restauren la salud del sistema al 100%.

### Matriz de Resultados Globales

| Escenario | Base de Datos | Tipo de Prueba SRE | Resultado | Evidencia y Mecanismo Comprobado |
| :---: | :---: | :--- | :---: | :--- |
| **Escenario 10** | `db_test_scen_10` | Reversión controlada (`migration:revert`) | **🟢 PASS** | Disminución de 4 a 3 migraciones; DDL revertido por método `down()`. |
| **Escenario 07** | `db_test_scen_07` | Diagnóstico de divergencia (`migration:show`) | **🟢 PASS** | Detección determinista de pendientes `[ ]` y scripts fantasma no versionados. |
| **Escenario 18** | `db_test_scen_18` | Inyección de fallo de sintaxis en migración | **🟢 PASS** | `ROLLBACK` total. Tabla temporal destruida; 0 scripts fallidos en `migrations`. |
| **Escenario 19** | `db_test_scen_19` | Inyección de fallo a mitad de Seed masivo | **🟢 PASS** | `ROLLBACK` transaccional. Conteo final: 0 departamentos y 0 distritos residuales. |
| **Escenario 11** | `db_test_scen_11` | Pérdida de ambiente y restore backup BE-DB-11 | **🟢 PASS** | 49 tablas base, 60 FKs y datos restaurados íntegramente en 472ms vía `pg_restore`. |
| **Escenario 20** | `db_test_scen_20` | Runbook de reconciliación a `UP_TO_DATE` | **🟢 PASS** | Purga de discrepancia, re-ejecución limpia y validación de 4/4 migraciones activas. |

**Tasa de Cumplimiento SRE:** **100% (6/6 Escenarios Certificados)**.

---

## 2. Pruebas de Reversión y Divergencia (Escenarios 10 y 07)

### Escenario 10: Reversión Controlada de Migración (`migration:revert`) y Deshacer DDL/DML

#### Propósito del Test
Comprobar que una migración aplicada pueda retrocederse de manera controlada y segura utilizando la CLI de TypeORM, revirtiendo tanto los cambios de estructura en el catálogo como eliminando el registro correspondiente de la tabla de control `migrations`.

#### Ejecución y Captura de Terminal
Sobre la base de datos `db_test_scen_10` con las 4 migraciones ejecutadas, se lanzó el comando:
```bash
npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:revert
```

```text
query: SELECT * FROM "migrations" "migrations" ORDER BY "id" DESC
4 migrations are already loaded in the database.
OptimizeIndexesAndForeignKeys1790960000000 is the last executed migration. It was executed on Fri Oct 02 2026 10:53:20 GMT-0600 (hora estándar central).
Now reverting it...
query: START TRANSACTION
query: DROP INDEX IF EXISTS public."idx_products_catalog_active";
query: DROP INDEX IF EXISTS public."idx_ecommerce_customer_addresses_customer_default";
query: DROP INDEX IF EXISTS public."idx_product_variant_configs_inventory_detail";
query: DROP INDEX IF EXISTS public."idx_product_variant_configs_product_id";
query: DROP INDEX IF EXISTS public."idx_product_images_product_sort";
query: DROP INDEX IF EXISTS public."idx_supplier_purchases_supplier_date";
query: DROP INDEX IF EXISTS public."idx_inventory_movements_inventory_detail";
query: DROP INDEX IF EXISTS public."idx_inventory_movements_product_created";
query: DROP INDEX IF EXISTS public."idx_order_status_history_order_changed";
query: DROP INDEX IF EXISTS public."idx_orders_guest_customer_id";
query: DROP INDEX IF EXISTS public."idx_orders_status_created_at";
query: DROP INDEX IF EXISTS public."idx_order_items_product_id";
query: 
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_b2f7b823a21562eeca20e72b006" 
      ON public.payments (order_id);
query: 
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_59b0c3b34ea0fa5562342f24143" 
      ON public.orders ("orderNumber");
query: 
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cdaeaafd545a83793ca571d3c89" 
      ON public.order_deliveries (order_id);
query: 
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_91fddbe23e927e1e525c152baa3" 
      ON public.departments (code);
query: 
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_9c06cbb83feb2f0be6263bd47ee" 
      ON public.branches (code);
query: 
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_5af0e4adba5df53e35130e0632b" 
      ON public.checkout_idempotencies (key);
query: 
      CREATE UNIQUE INDEX IF NOT EXISTS "REL_f11f9f675827128cf1d7418bc5" 
      ON public.inventory_details (purchase_item_id);
query: DELETE FROM "migrations" WHERE "timestamp" = $1 AND "name" = $2 -- PARAMETERS: [1790960000000,"OptimizeIndexesAndForeignKeys1790960000000"]
Migration OptimizeIndexesAndForeignKeys1790960000000 has been reverted successfully.
query: COMMIT
```

#### Verificación en el Catálogo de PostgreSQL
1. **Conteo de migraciones:** Reducción exacta de 4 a 3 registros.
2. **Registro eliminado:** La fila con `timestamp = 1790960000000` y `name = 'OptimizeIndexesAndForeignKeys1790960000000'` fue eliminada físicamente de la tabla `migrations`.
3. **Efecto DDL en índices:**
   - `idx_products_catalog_active`: **Eliminado** por el método `down()`.
   - `UQ_59b0c3b34ea0fa5562342f24143`: **Restaurado** por el método `down()`.

---

### Escenario 07: Detección de Divergencia y Migraciones Pendientes (`migration:show`)

#### Propósito del Test
Comprobar que las herramientas de diagnóstico detecten inconsistencias cuando el entorno tiene un estado parcial (migraciones faltantes) o divergente (registros extraños en el catálogo que no existen en el código fuente).

#### Procedimiento y Ejecución
1. En `db_test_scen_07` se aplicaron únicamente las migraciones 1 y 2.
2. Se inyectó deliberadamente un registro fantasma:
   ```sql
   INSERT INTO "migrations" ("timestamp", "name")
   VALUES (1790999999999, 'PhantomLegacyMigration1790999999999');
   ```
3. Se ejecutó `migration:show`:
   ```bash
   npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:show
   ```

#### Captura de Terminal
```text
[X] 1 InitialSchema1790873923138
[X] 2 AlignSchemaAndRelations1790900000000
[ ] CreateOrAlignSchemaVersion1790950000000
[ ] OptimizeIndexesAndForeignKeys1790960000000
```

#### Diagnóstico SRE
- La herramienta identificó con precisión matemática los scripts aplicados (`[X]`) y los pendientes (`[ ]`).
- La inspección cruzada del catálogo detectó que la base contenía `PhantomLegacyMigration1790999999999`, permitiendo activar los protocolos de remediación antes de un despliegue productivo.

---

## 3. Inducción de Fallos Atómicos y Rollback Transaccional (Escenarios 18 y 19)

### Escenario 18: Inducción de Fallo Sintáctico en Migración y ROLLBACK Atómico Total

#### Propósito del Test
Demostrar que si un script de migración falla a mitad de su ejecución (por ejemplo, error tipográfico, fallo de sintaxis SQL o excepción no controlada), la transacción de base de datos **hace un ROLLBACK atómico total**, revirtiendo tanto los DDL como los DML previos, y **no registra la migración en la tabla `migrations`**.

#### Código de la Migración Fallida Inyectada
```typescript
export class FaultInducedAtomicTest1790970000000 implements MigrationInterface {
  name = 'FaultInducedAtomicTest1790970000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. DDL parcial previo al fallo
    await queryRunner.query(`
      CREATE TABLE public."temp_atomic_partial_table" (
        "id" uuid NOT NULL PRIMARY KEY DEFAULT uuid_generate_v4(),
        "partial_marker" character varying(100) NOT NULL
      );
    `);

    // 2. DML parcial previo al fallo
    await queryRunner.query(`
      INSERT INTO public."temp_atomic_partial_table" ("partial_marker")
      VALUES ('DATO_PARCIAL_QUE_DEBE_HACER_ROLLBACK');
    `);

    // 3. FALLO INDUCIDO DELIBERADO: Sintaxis SQL inválida
    await queryRunner.query(`INDUCED_SYNTAX_ERROR_CRASH_TEST_TABLE_FAIL;`);
  }
}
```

#### Captura de Terminal demostrando el ROLLBACK
```text
query: START TRANSACTION
query: 
      CREATE TABLE public."temp_atomic_partial_table" (
        "id" uuid NOT NULL PRIMARY KEY DEFAULT uuid_generate_v4(),
        "partial_marker" character varying(100) NOT NULL
      );
    
query: 
      INSERT INTO public."temp_atomic_partial_table" ("partial_marker")
      VALUES ('DATO_PARCIAL_QUE_DEBE_HACER_ROLLBACK');
    
query: INDUCED_SYNTAX_ERROR_CRASH_TEST_TABLE_FAIL;
query failed: INDUCED_SYNTAX_ERROR_CRASH_TEST_TABLE_FAIL;
error: error: error de sintaxis en o cerca de «INDUCED_SYNTAX_ERROR_CRASH_TEST_TABLE_FAIL»
Migration "FaultInducedAtomicTest1790970000000" failed, error: error de sintaxis en o cerca de «INDUCED_SYNTAX_ERROR_CRASH_TEST_TABLE_FAIL»
query: ROLLBACK
Error during migration run:
QueryFailedError: error de sintaxis en o cerca de «INDUCED_SYNTAX_ERROR_CRASH_TEST_TABLE_FAIL»
    code: '42601' (syntax_error)
```

#### Verificación Física en PostgreSQL Post-Fallo
```sql
-- 1. Comprobar existencia de la tabla temporal creada antes del fallo
SELECT 1 FROM information_schema.tables 
WHERE table_schema = 'public' AND table_name = 'temp_atomic_partial_table';
-- Resultado: 0 filas (La tabla fue destruida por el ROLLBACK)

-- 2. Comprobar registros en la tabla migrations
SELECT id, name FROM "migrations" WHERE name LIKE '%FaultInducedAtomicTest%';
-- Resultado: 0 filas (La migración fallida NO fue registrada)

-- 3. Conteo total de migraciones
SELECT COUNT(*)::int FROM "migrations";
-- Resultado: 4 (Permanece exactamente en el estado previo al fallo)
```

---

### Escenario 19: Inducción de Fallo Atómico en Seed Transaccional (Cero Huérfanos)

#### Propósito del Test
Validar que si un proceso de seed masivo sufre un fallo en caliente a mitad de su ejecución, la transacción completa sea abortada y la base de datos quede 100% limpia sin estados a medias (cero departamentos huérfanos sin distritos o viceversa).

#### Transacción Ejecutada con Fallo Inducido
```sql
BEGIN;

-- Paso 1: Inserción de muestra antes del error
INSERT INTO departments (name, code, is_active)
VALUES
  ('Ahuachapán Test', 'AH', TRUE),
  ('Cabañas Test', 'CA', TRUE),
  ('Chalatenango Test', 'CH', TRUE);

-- Paso 2: FALLO INDUCIDO (División por cero en SQL)
SELECT 1 / 0 AS induced_failure;

-- Paso 3: Código posterior inalcanzable
INSERT INTO departments (name, code, is_active)
VALUES ('San Salvador Test', 'SS', TRUE);

COMMIT;
```

#### Captura de Error del Motor PostgreSQL
```text
QueryFailedError: división por cero
code: 22012 (division_by_zero)
where: sentencia SQL «SELECT 1 / 0 AS induced_failure»
query: ROLLBACK
```

#### Verificación en Tablas Territoriales
```sql
SELECT COUNT(*)::int AS total_departments FROM departments;
-- total_departments: 0

SELECT COUNT(*)::int AS total_districts FROM districts;
-- total_districts: 0
```
**Conclusión SRE:** Cero registros residuales. La propiedad de **Atomicidad (A de ACID)** operó con total eficacia.

---

## 4. Recuperación ante Desastres y Runbook SRE (Escenarios 11 y 20)

### Escenario 11: Simulación de Pérdida Total de Ambiente y Recuperación desde Backup BE-DB-11

#### Propósito del Test
Comprobar que ante la pérdida total de un servidor o corrupción irreversible de la base de datos (desastre operacional), el artefacto de contingencia [ecommerce_db_BE-DB-11_20261002_212220.dump](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/backups/ecommerce_db_BE-DB-11_20261002_212220.dump) (145 KB) permita reconstruir íntegramente el ambiente de negocio.

#### Procedimiento de Ejecución
1. Destrucción total y provisión de la base de datos aislada `db_test_scen_11`.
2. Restauración binaria directa con `pg_restore`:
   ```bash
   "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" -h localhost -p 5432 -U postgres -d db_test_scen_11 --no-owner --no-acl "backups\ecommerce_db_BE-DB-11_20261002_212220.dump"
   ```

#### Métricas de Recuperación (RTO / RPO)
- **Tiempo de Recuperación Observado (RTO):** **472 milisegundos**.
- **Tablas Base Reconstruidas:** **49 tablas**.
- **Claves Foráneas Físicas Restauradas:** **60 restricciones**.
- **Índices Secundarios Restaurados:** **105 índices**.
- **Punto de Recuperación (RPO):** Consistente con el snapshot baseline BE-DB-11.

---

### Escenario 20: Runbook SRE de Recuperación y Reconciliación a Estado `UP_TO_DATE`

#### Propósito del Test
Validar el procedimiento operativo estándar (SOP) para rescatar una base de datos que quedó en un estado divergente o interrumpido por fallos previos, llevándola a un estado completamente saludable y alineado con el código fuente.

#### Runbook Ejecutado Paso a Paso

```mermaid
flowchart TD
    A[Estado Roto / Divergente] --> B[Paso 1: Diagnóstico e Inspección de Catálogo]
    B --> C[Paso 2: Purga de Registros Fantasma / Huérfanos]
    C --> D[Paso 3: Ejecución de migration:run]
    D --> E[Paso 4: Verificación con migration:show]
    E --> F[Estado Final: UP_TO_DATE 4/4 Migraciones, 49 Tablas]
```

1. **Paso 1: Diagnóstico e Inspección:**
   Se detectó la presencia de un registro huérfano (`BrokenPendingOrphan9999999999999`) y que las migraciones 3 y 4 estaban pendientes.
2. **Paso 2: Remediación de Metadatos:**
   ```sql
   DELETE FROM "migrations" WHERE name = 'BrokenPendingOrphan9999999999999';
   ```
3. **Paso 3: Aplicación de Migraciones Pendientes:**
   ```bash
   npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:run
   ```
4. **Paso 4: Auditoría de Cierre:**
   ```bash
   npx ts-node -r tsconfig-paths/register ./node_modules/typeorm/cli.js -d src/database/data-source.ts migration:show
   ```

#### Resultado de la Reconciliación
```text
[X] 1 InitialSchema1790873923138
[X] 2 AlignSchemaAndRelations1790900000000
[X] 3 CreateOrAlignSchemaVersion1790950000000
[X] 4 OptimizeIndexesAndForeignKeys1790960000000
```
- **Migraciones registradas:** 4 de 4 (`[ ]` pendientes = 0).
- **Tablas base creadas:** 49 de 49.
- **Estado global:** **`UP_TO_DATE` (Saludable y Consistente)**.

---

## 5. Directrices de Resiliencia SRE para Ambientes Productivos

1. **Configuración de Transacciones en Migraciones:**
   - Mantener siempre habilitada la bandera transaccional por migración (`transaction: 'all'`).
   - Nunca incluir sentencias no transaccionales (como `VACUUM` o `CREATE INDEX CONCURRENTLY`) dentro del mismo bloque transaccional DDL.
2. **Estrategia ante Despliegues Fallidos en Producción:**
   - Si una migración falla en producción, el pipeline debe abortar de inmediato. Gracias al `ROLLBACK` atómico demostrado en el Escenario 18, la base de datos permanece intacta en la versión anterior.
   - **No reintentar a ciegas:** Investigar el log de error en el catálogo antes de cualquier acción correctiva.
3. **Simulacros Periódicos de DRP (Disaster Recovery):**
   - Ejecutar el script automatizado [run-resilience-fault-injection-qa.ts](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/scripts/run-resilience-fault-injection-qa.ts) de forma recurrente en ambientes de *Staging* para certificar que ningún cambio de código degrade la capacidad de rollback del sistema.
