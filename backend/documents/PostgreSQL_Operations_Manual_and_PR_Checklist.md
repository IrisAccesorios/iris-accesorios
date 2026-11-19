# Manual Definitivo de Operación y Mantenimiento de Base de Datos
## & Checklist Obligatorio para Pull Requests (PRs) de Migraciones

**Código del Documento:** `SOP-OPS-DB-MANUAL-001`  
**Versión:** `1.0.0`  
**Área Responsable:** DevOps Process Lead & Senior Technical Writing  
**Clasificación:** Manual Operacional y Estándar de Proceso (Obligatorio)  
**Fecha de Publicación:** 2026-10-06  
**Estado:** `APPROVED & IN FORCE`

---

## 1. Propósito y Alcance

Este documento constituye la referencia operacional central para la administración, evolución y salvaguarda de la base de datos PostgreSQL del proyecto en todos sus ciclos de vida (Desarrollo Local, Staging, QA y Producción).

Proporciona los procedimientos paso a paso para todos los escenarios operativos y define el **Checklist Obligatorio de Aprobación de Pull Requests (PRs)** que todo ingeniero backend debe completar antes de fusionar cambios de esquema.

---

## 2. Manual Operativo Unificado de Base de Datos

### 2.1. Escenario A: Base Nueva (Fresh Setup desde Cero)

Utilizado al configurar un nuevo entorno de desarrollo, levantar una réplica limpia o aprovisionar una nueva máquina de CI/CD.

```
┌─────────────────┐     ┌───────────────────────┐     ┌──────────────────────┐     ┌────────────────────────┐
│ 1. db:clean     │ ──► │ 2. migration:run      │ ──► │ 3. seed:geo          │ ──► │ 4. db:baseline         │
│ (Catálogo vacío)│     │ (Crear 49 tablas DDL) │     │ (14 depto / 262 dist)│     │ (Registrar v1.0.0 FSM) │
└─────────────────┘     └───────────────────────┘     └──────────────────────┘     └────────────────────────┘
```

#### Procedimiento Paso a Paso:
1. **Configuración de Variables de Entorno (`.env`):**
   Asegurar que el archivo `.env` en la raíz de `backend` tenga configuradas las credenciales de PostgreSQL:
   ```env
   DB_HOST=localhost
   DB_PORT=5432
   DB_USERNAME=postgres
   DB_PASSWORD=********
   DB_NAME=ecommerce_db
   ```
2. **Sanitización y Creación Limpia:**
   ```bash
   # Opción CLI automatizada del proyecto
   pnpm db:clean
   ```
   *Equivalente SQL administrativo:*
   ```sql
   DROP DATABASE IF EXISTS ecommerce_db;
   CREATE DATABASE ecommerce_db WITH OWNER = postgres ENCODING = 'UTF8';
   ```
3. **Ejecución de la Suite Completa de Migraciones DDL:**
   ```bash
   pnpm migration:run
   ```
   *Verificación obligatoria:*
   ```bash
   pnpm typeorm migration:show
   # Confirmar que todas las migraciones aparezcan con marca [X]
   ```
4. **Carga Idempotente del Seed Territorial:**
   ```bash
   pnpm seed:geo
   pnpm seed:geo:validate
   # Debe retornar: "TODAS LAS COMPROBACIONES PASARON SATISFACTORIAMENTE (6/6)"
   ```
5. **Certificación y Establecimiento de Línea Base Inicial:**
   ```bash
   pnpm db:baseline -- --apply --target-version v1.0.0
   ```

---

### 2.2. Escenario B: Base Existente (Actualización y Aplicación de Deltas)

Utilizado en despliegues incrementales cuando la base ya contiene datos transaccionales de negocio.

#### Procedimiento Paso a Paso:
1. **Inspección de Estado y Migraciones Pendientes:**
   ```bash
   pnpm typeorm migration:show
   ```
   Identificar si existen scripts marcados como `[ ]` (pendientes de aplicación).
2. **Modo Dry-Run de Auditoría de Línea Base:**
   Antes de mutar la base, comprobar la salud del esquema actual:
   ```bash
   pnpm db:baseline -- --dry-run
   ```
3. **Generación Obligatoria de Backup Preventivo (Fail-Safe):**
   ```bash
   # En Windows PowerShell
   pg_dump -h localhost -p 5432 -U postgres -F c -b -v -f "backups/pre_delta_$(Get-Date -Format 'yyyyMMdd_HHmmss').dump" ecommerce_db

   # En Linux / Bash
   pg_dump -h localhost -p 5432 -U postgres -F c -b -v -f "backups/pre_delta_$(date +%Y%m%d_%H%M%S).dump" ecommerce_db
   ```
4. **Aplicación Transaccional del Delta:**
   ```bash
   pnpm migration:run
   ```
5. **Verificación Post-Aplicación:**
   ```bash
   pnpm typeorm migration:show
   # Confirmar que las nuevas migraciones aplicadas estén en estado [X]
   ```

---

### 2.3. Escenario C: Procedimiento de Baseline (`db-baseline.ts`)

La herramienta de baseline audita la integridad física del catálogo, valida la invariante territorial y registra el estado lógico en `schema_version`.

#### 1. Modo Simulación / Solo Lectura (`--dry-run`):
No altera ningún registro en la base de datos. Emite el diagnóstico estructural completo:
```bash
# Modo estándar en consola
pnpm db:baseline -- --dry-run

# Modo estructurado JSON para integración continua (CI)
pnpm db:baseline -- --dry-run --format json

# Exportar reporte en Markdown para adjuntar a PR o ticket
pnpm db:baseline -- --dry-run --format markdown --output audit-report.md
```

#### 2. Modo Aplicación Persistente (`--apply`):
Registra formalmente la versión sólo si la base de datos pasa el 100% de las validaciones canónicas:
```bash
# Registrar la versión canónica objetivo
pnpm db:baseline -- --apply --target-version v1.0.0
```
*Garantías del CLI:*
- Calcula y sella la huella digital SHA-256 del esquema.
- Bloquea el registro si detecta tablas core faltantes o huérfanos geográficos.
- Actualiza la máquina de estados finita (`schema_version`) preservando el histórico.

---

### 2.4. Escenario D: Carga Segura de Seeds Maestros

Los seeds maestros contienen datos canónicos de referencia (territoriales, catálogos fijos) y **nunca deben ejecutarse dentro de migraciones DDL**.

#### Comandos Oficiales:
```bash
# 1. Carga masiva idempotente (ON CONFLICT DO UPDATE / NOTHING)
pnpm seed:geo

# 2. Validación de consistencia física y lógica
pnpm seed:geo:validate
```

#### Consultas SQL de Verificación Manual Rápida:
```sql
-- Verificar 14 departamentos
SELECT COUNT(*) FROM departments; -- Esperado: 14

-- Verificar 262 distritos
SELECT COUNT(*) FROM districts;   -- Esperado: 262

-- Verificar 0 huérfanos
SELECT COUNT(*) FROM districts d
LEFT JOIN departments dep ON d.department_id = dep.id
WHERE dep.id IS NULL;            -- Esperado: 0
```

---

### 2.5. Escenario E: Copia de Seguridad y Restauración Segura (Backup & Restore)

#### 1. Respaldo Lógico / Físico (`pg_dump`):
Siempre debe generarse en formato personalizado binario comprimido (`-F c`):
```bash
# Comando estándar recomendado
pg_dump -h $DB_HOST -p $DB_PORT -U $DB_USERNAME -F c -b -v -f "backups/ecommerce_db_$(date +%Y%m%d_%H%M%S).dump" ecommerce_db
```
*Parámetros explicados:*
- `-F c`: Formato *custom* comprimido, permite restauración selectiva y paralela.
- `-b`: Incluye *large objects* (BLOBs).
- `-v`: Modo verboso con métricas de progreso.

#### 2. Recuperación Segura (`pg_restore`):
Ante una falla catastrófica, recrear el esquema de forma limpia desde el snapshot:
```bash
# 1. Terminar conexiones activas hacia la base de datos objetivo
psql -h $DB_HOST -p $DB_PORT -U $DB_USERNAME -d postgres -c "
  SELECT pg_terminate_backend(pid) 
  FROM pg_stat_activity 
  WHERE datname = 'ecommerce_db' AND pid <> pg_backend_pid();
"

# 2. Ejecutar restauración limpia
pg_restore -h $DB_HOST -p $DB_PORT -U $DB_USERNAME -d ecommerce_db --clean --if-exists -v "backups/archivo_backup.dump"
```
*Parámetros explicados:*
- `--clean`: Elimina objetos de la base antes de recrearlos.
- `--if-exists`: Evita errores en el `DROP` si el objeto aún no existía.

---

## 3. Flujo Canónico de Promoción de Cambios de Esquema entre Entornos

Los cambios de esquema deben atravesar un ciclo determinista de promoción que garantice que ningún DDL bloqueante o no probado alcance los datos de producción:

```
┌───────────────────────┐
│  DESARROLLO (LOCAL)   │
│  - Crear migración TS │
│  - Test up() y down() │
│  - Paridad Entity/DDL │
└───────────┬───────────┘
            │
            ▼  [Pull Request + Checklist Obligatorio]
┌───────────────────────┐
│     STAGE / QA        │
│  - Backup preventivo  │
│  - migration:run auto │
│  - db:baseline audit  │
│  - Tests E2E de carga │
└───────────┬───────────┘
            │
            ▼  [Aprobación Formal DBA / Release Lead]
┌───────────────────────┐
│      PRODUCCIÓN       │
│  - Snapshot Dump      │
│  - Migración Off-Peak │
│  - Zero-Downtime DDL  │
│  - Baseline vX.Y.Z    │
└───────────────────────┘
```

### 3.1. Puertas de Calidad por Entorno (*Quality Gates*)

| Entorno | Disparador | Controles Obligatorios | Acción ante Fallo |
| :--- | :--- | :--- | :--- |
| **1. Desarrollo** | Cambio local del desarrollador | - Compilación TypeScript limpia (`nest build`).<br>- Ejecución de `migration:run` y prueba de `migration:revert`.<br>- 100% de la suite de pruebas aprobada (`pnpm test`). | Corregir localmente antes de abrir el PR. |
| **2. QA / Staging** | Fusión del PR a rama `develop` | - Validación del Checklist de PR por 2 revisores.<br>- Reconstrucción automática *Clean Slate* en pipeline de CI.<br>- Verificación de `seed:geo:validate` (6/6 passed). | Pipeline falla; se bloquea el merge al release candidate. |
| **3. Producción** | Despliegue de Release (Tag `vX.Y.Z`) | - Respaldo obligatorio con verificación de checksum.<br>- Ejecución de DDL con timeout de locks acotado.<br>- Registro final inmutable en `schema_version`. | Activación inmediata del Plan de Recuperación (`pg_restore`). |

---

## 4. Checklist Obligatorio para Pull Requests (PRs) de Migraciones

> **INSTRUCCIÓN PARA DESARROLLADORES:**  
> Copia y pega el siguiente bloque en la descripción de tu Pull Request cuando agregues o modifiques archivos de migración o entidades TypeORM. **Ningún PR será aprobado ni fusionado si una sola casilla permanece sin justificación o sin marcar.**

```markdown
<!-- INICIO DE LA PLANTILLA DE PULL REQUEST -->
## 📋 Checklist de Revisión de Migraciones y Esquema de Base de Datos

### 1. Metadatos del Cambio
- **Migración / Script:** `src/database/migrations/{TIMESTAMP}-{NOMBRE}.ts`
- **Ticket / Épica:** `BE-DB-XX` / `PROJ-XXXX`
- **Tipo de Cambio:** [ ] Adición de Tabla / [ ] Nueva Columna / [ ] Nuevo Índice / [ ] Restricción FK/UQ / [ ] Refactorización

---

### 2. Controles de Código e Idempotencia
- [ ] **Inmutabilidad del Historial:** Ningún archivo de migración preexistente ha sido modificado ni renombrado (sólo se agregó un nuevo archivo cronológico hacia adelante).
- [ ] **Método `up()` Completo:** Contiene todas las sentencias DDL requeridas utilizando sintaxis defensiva (`IF NOT EXISTS` o validaciones de catálogo).
- [ ] **Método `down()` Reversible:** El método `down()` fue implementado y probado localmente, revirtiendo exactamente los objetos creados por `up()` en orden inverso.
- [ ] **Prueba de Reejecución Consecutiva:** Se ejecutó `pnpm migration:run` dos veces consecutivas en local sin errores de colisión.
- [ ] **Configuración Segura del ORM:** Se verificó que `synchronize: false` permanezca estrictamente deshabilitado en `data-source.ts`.

---

### 3. Estándar de Nomenclatura y Restricciones Físicas
- [ ] **Tablas:** Nombradas en `snake_case` y en **plural** (ej. `customer_addresses`).
- [ ] **Columnas:** Nombradas en `snake_case` y en **singular** (ej. `discount_ends_at`).
- [ ] **Auditoría Temporal:** Todas las columnas de fecha usan `TIMESTAMP WITH TIME ZONE` (`created_at`, `updated_at`, `deleted_at`).
- [ ] **Claves Foráneas (FK):**
  - [ ] Nombradas bajo el estándar `fk_{tabla_origen}_{tabla_destino}` o hash TypeORM consistente.
  - [ ] Regla de borrado explícitamente declarada (`ON DELETE CASCADE`, `RESTRICT` o `SET NULL`). Prohibido omitir.
  - [ ] **Índice de Cobertura de FK Creado:** Se creó un índice B-Tree sobre la columna FK para evitar Sequential Scans en JOINs.
- [ ] **Restricciones UNIQUE y CHECK:** Nombradas con prefijo `uq_{tabla}_{columna}` y `chk_{tabla}_{regla}`.

---

### 4. Aislamiento de Seeds y Pruebas Unitarias
- [ ] **Cero DML en Migraciones:** La migración no contiene sentencias `INSERT` de datos de negocio o datos maestros (reservados exclusivamente para `src/database/seeds/`).
- [ ] **Validación de Seeds:** Se ejecutó `pnpm seed:geo:validate` y pasó 6/6 comprobaciones.
- [ ] **Suite de Pruebas Backend:** Se ejecutó `pnpm test` y el 100% de las suites pasaron exitosamente.
- [ ] **Compilación TypeScript:** El comando `nest build` compila con código de salida 0.

---

### 5. Evidencias de Ejecución Local
```text
[Pegar aquí la salida de 'pnpm typeorm migration:show' demostrando [X] en la nueva migración]
```

**Revisor Responsable (Peer Reviewer):** @username  
**Aprobación de Arquitectura de Datos (Tech Lead / DBA):** @username  
<!-- FIN DE LA PLANTILLA DE PULL REQUEST -->
```

---

## 5. Glosario de Comandos Frecuentes de la CLI

| Tarea Operacional | Comando CLI | Propósito |
| :--- | :--- | :--- |
| **Limpiar y Recrear Base** | `pnpm db:clean` | Destruye y recrea `ecommerce_db` vacía. |
| **Ejecutar Migraciones** | `pnpm migration:run` | Aplica todas las migraciones DDL pendientes. |
| **Consultar Estado** | `pnpm typeorm migration:show` | Muestra qué migraciones están aplicadas `[X]` o pendientes `[ ]`. |
| **Revertir Última Migración** | `pnpm migration:revert` | Ejecuta el método `down()` del último script (Sólo Desarrollo). |
| **Cargar Seed Geográfico** | `pnpm seed:geo` | Inserta los 14 departamentos y 262 distritos de El Salvador. |
| **Validar Integridad de Seed** | `pnpm seed:geo:validate` | Ejecuta las 6 reglas de integridad referencial del seed. |
| **Auditar Baseline (Dry-Run)** | `pnpm db:baseline -- --dry-run` | Audita la base sin modificar datos (solo lectura). |
| **Sellar Baseline (Apply)** | `pnpm db:baseline -- --apply --target-version v1.0.0` | Certifica y registra formalmente la versión en `schema_version`. |
| **Compilar Backend** | `pnpm run build` | Compila el proyecto NestJS con `tsc` / `nest build`. |
| **Correr Tests Unitarios** | `pnpm test` | Ejecuta las 133 suites de prueba automatizadas. |
