# Norma de Gobernanza y Convención de Nombres de Base de Datos
**Código del Estándar:** `STD-DBA-GOV-NAMING-001`  
**Versión:** `1.0.0`  
**Área Responsable:** Database Governance & Lead Backend Architecture  
**Clasificación:** Normativa Obligatoria para Ingeniería y DevOps  
**Fecha de Emisión:** 2026-10-06  
**Estado:** `APPROVED & IN FORCE`

---

## 1. Propósito y Alcance

Este estándar técnico establece las directrices inmutables para el diseño, nombrado, versionado, mantenimiento de esquemas y recuperación ante desastres en el ecosistema PostgreSQL / TypeORM / NestJS.

Aplica a todos los desarrolladores de backend, administradores de bases de datos (DBA), ingenieros de DevOps y pipelines automatizados de CI/CD del proyecto.

---

## 2. Auditoría de Calidad e Inmutabilidad del Historial de Migraciones

### 2.1. Regla Canónica de Inmutabilidad del Historial
> **REGLA DE ORO DE GOBERNANZA:**  
> **Una vez que un archivo de migración ha sido fusionado a la rama principal (`main` / `develop`) o ejecutado en cualquier ambiente compartido (Staging, QA o Producción), dicho archivo adquiere el estatus de OBJETO INMUTABLE.**

- **Prohibición de Edición Retrospectiva:** Queda terminantemente prohibido modificar, renombrar o eliminar scripts de migración históricos para corregir errores posteriores.
- **Principio Forward-Only:** Toda corrección de tipos, renombramiento, adición de restricciones o ajuste de índices debe implementarse **exclusivamente mediante una nueva migración incremental hacia adelante** (`forward migration`).
- **Excepción Única de Portabilidad Multi-OS:** Únicamente se admitieron parches defensivos no destructivos (ej. el bloque defensivo `DO $$ BEGIN CREATE EXTENSION IF NOT EXISTS "uuid-ossp"; EXCEPTION ... END $$;`) para garantizar la ejecución limpia en entornos Windows/Linux sin alterar la estructura física ni el orden de aplicación.

### 2.2. Inventario y Auditoría de Calidad del Historial de Migraciones

La auditoría formal de los archivos presentes en [`src/database/migrations/`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/database/migrations) certifica el 100% de cumplimiento técnico:

| Archivo de Migración | Clase TypeScript | Timestamp Unix | Coherencia `up()` | Coherencia `down()` | Propósito Técnico y Gobernanza |
| :--- | :--- | :---: | :---: | :---: | :--- |
| [`1790873923138-InitialSchema.ts`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/database/migrations/1790873923138-InitialSchema.ts) | `InitialSchema1790873923138` | `1790873923138` | Completo (49 tablas) | Drop inverso ordenado | Creación de la estructura fundacional del dominio e-commerce y backoffice. |
| [`1790900000000-AlignSchemaAndRelations.ts`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/database/migrations/1790900000000-AlignSchemaAndRelations.ts) | `AlignSchemaAndRelations1790900000000` | `1790900000000` | Defensivo e idempotente | Reversión de defaults | Normalización de relaciones, constraints y alineación de tipos con TypeORM. |
| [`1790950000000-CreateOrAlignSchemaVersion.ts`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/database/migrations/1790950000000-CreateOrAlignSchemaVersion.ts) | `CreateOrAlignSchemaVersion1790950000000` | `1790950000000` | Idempotente con trigger | Drop de triggers e índices | Creación de la tabla `schema_version`, índices de unicidad y trigger FSM. |
| [`1790960000000-OptimizeIndexesAndForeignKeys.ts`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/database/migrations/1790960000000-OptimizeIndexesAndForeignKeys.ts) | `OptimizeIndexesAndForeignKeys1790960000000` | `1790960000000` | Depuración y creación | Recreación de índices | Depuración de 7 redundancias, cobertura de FKs críticas y `ANALYZE`. |

---

## 3. Estándar Oficial de Nomenclatura de Objetos

Todos los identificadores de PostgreSQL deben cumplir con el estándar `lower_snake_case`, delimitados por longitud máxima de 63 caracteres (límite nativo `NAMEDATALEN` de PostgreSQL):

```
┌──────────────────────────┬─────────────────────────────┬───────────────────────────────────────────┐
│ Objeto de Base de Datos  │ Formato / Convención        │ Ejemplos Válidos                          │
├──────────────────────────┼─────────────────────────────┼───────────────────────────────────────────┤
│ Tablas                   │ snake_case en PLURAL        │ departments, order_items, users           │
│ Columnas                 │ snake_case en SINGULAR      │ unit_cost, created_at, delivery_cost      │
│ Claves Primarias (PK)    │ pk_{tabla}                  │ pk_departments, pk_orders                 │
│ Claves Foráneas (FK)     │ fk_{origen}_{destino}       │ fk_districts_departments, fk_orders_users │
│ Restricciones UNIQUE     │ uq_{tabla}_{columna(s)}     │ uq_departments_code, uq_users_email       │
│ Restricciones CHECK      │ chk_{tabla}_{regla}         │ chk_cart_item_quantity_positive           │
│ Índices B-Tree Generales │ idx_{tabla}_{columna(s)}    │ idx_orders_customer_created_at            │
│ Archivos de Migración    │ {Timestamp}-{Accion}.ts     │ 1790960000000-OptimizeIndexesAndForeign...│
└──────────────────────────┴─────────────────────────────┴───────────────────────────────────────────┘
```

### 3.1. Reglas Detalladas por Objeto

#### A. Tablas
- Siempre en **plural**, sustantivos en minúsculas separados por guion bajo: `customers`, `supplier_purchases`, `inventory_details`.
- Tablas pivote (Muchos a Muchos): Combinación de ambas entidades en orden alfabético o de jerarquía: `role_permissions`, `user_roles`.
- Tablas de configuración singleton: Sufijo explícito `_config` o `_page`: `content_logo_config`, `content_about_us_page`.

#### B. Columnas
- Siempre en **minúsculas** (`snake_case`). Prohibido camelCase en identificadores SQL físicos.
- Claves foráneas: `{entidad_singular}_id`: `department_id`, `supplier_id`, `customer_id`.
- Flags booleanos: Prefijo `is_`, `has_` o `allows_`: `is_active`, `is_default`, `allows_pickup`.
- Columnas de auditoría temporal: `created_at`, `updated_at`, `deleted_at` obligatoriamente bajo el tipo de datos `TIMESTAMP WITH TIME ZONE` (`TIMESTAMPTZ`).

#### C. Claves Primarias y Restricciones
- **PK:** `pk_{tabla}` (ej. `pk_districts`). En migraciones legacy autogeneradas por TypeORM, se preservan los identificadores hash (`PK_8c82d7f526340ab734260ea46be`) por estabilidad del catálogo.
- **FK:** `fk_{tabla_origen}_{tabla_destino}` o `fk_{tabla_origen}_{columna}`. Deben especificar explícitamente su regla referencial (`ON DELETE CASCADE`, `RESTRICT` o `SET NULL`). Prohibido omitir `ON DELETE`.
- **UNIQUE:** `uq_{tabla}_{columnas}`.
- **CHECK:** `chk_{tabla}_{regla}` (ej. `chk_content_service_position`).

#### D. Índices
- **Convención:** `idx_{tabla}_{columna1}_{columna2}` para índices compuestos.
- **Índices Parciales (Filtrados):** Deben reflejar su condición de filtrado: `idx_products_catalog_active` (`WHERE deleted_at IS NULL AND is_published = TRUE AND status = 'ACTIVE'`).

#### E. Archivos y Clases de Migración TypeORM
- **Archivo:** `{TimestampUnixMiliegundos}-{NombreAccionDescriptivo}.ts`
  * Ejemplo: `1790960000000-OptimizeIndexesAndForeignKeys.ts`
- **Clase TypeScript:** `{NombreAccionDescriptivo}{TimestampUnixMiliegundos}`
  * Ejemplo: `OptimizeIndexesAndForeignKeys1790960000000`
- **Regla:** El nombre de la clase dentro del archivo y la propiedad `name = '...'` **deben coincidir exactamente** con el nombre registrado en la tabla `migrations`.

---

## 4. Separación Conceptual de Responsabilidades

Existe una separación arquitectónica estricta entre tres capas del sistema que **bajo ninguna circunstancia deben solaparse**:

```
┌────────────────────────────────────────────────────────────────────────┐
│                        ARQUITECTURA DE DATOS                           │
├──────────────────────────┬───────────────────────┬─────────────────────┤
│   CAPA 1: DDL DEL ORM    │ CAPA 2: LÍNEA BASE    │ CAPA 3: DATOS       │
│                          │ DE ARQUITECTURA       │ MAESTROS (SEEDS)    │
├──────────────────────────┼───────────────────────┼─────────────────────┤
│ Tabla: `migrations`      │ Tabla: `schema_version│ Archivo SQL / CLI:  │
│ Motor: TypeORM Runner    │ Motor: db-baseline CLI│ seed-geo.ts         │
│ Tipo: Evolución Física   │ Tipo: Estado Lógico   │ Tipo: Datos Fijos   │
└──────────────────────────┴───────────────────────┴─────────────────────┘
```

### 4.1. Matriz Comparativa: `migrations` vs `schema_version`

| Dimensión | Tabla `migrations` (TypeORM) | Tabla `schema_version` (Línea Base / Gobernanza) |
| :--- | :--- | :--- |
| **Rol Técnico** | Registro transaccional de ejecución de scripts DDL. | Certificación formal del estado lógico y funcional de la base de datos. |
| **Propietario** | TypeORM CLI / Driver PostgreSQL. | Sistema de Gobernanza de Arquitectura ([`scripts/db-baseline.ts`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/scripts/db-baseline.ts)). |
| **Estructura** | `id`, `timestamp` (bigint), `name` (varchar). | `id`, `version`, `status`, `checksum` (SHA-256), `applied_at`, `is_current`, `executed_by`, `diagnostics`. |
| **Frecuencia** | Una fila por cada archivo de migración `.ts`. | Una fila por cada hito de versión de software (ej. `v1.0.0`, `v1.1.0`). |
| **Semántica** | *¿Qué archivos de migración ya corrieron en este ambiente?* | *¿En qué estado de release arquitectónico se encuentra la base y cuál es su firma criptográfica?* |
| **Validación** | Sólo comprueba que el script no falló en SQL. | Audita tipos físicos, claves foráneas activas, invariantes geográficas y cero huérfanos. |
| **Autómata (FSM)** | No aplica (lineal ascendente). | Máquina de estados finita forzada por trigger (`trg_enforce_schema_state_transition`). |

### 4.2. Aislamiento Estricto de los Datos Maestros (Seeds)

> **REGLA DE AISLAMIENTO DDL vs DML:**  
> **Las migraciones de TypeORM deben contener EXCLUSIVAMENTE operaciones de DDL (`CREATE`, `ALTER`, `DROP`). Ninguna migración de TypeORM debe insertar datos maestros de negocio.**

1. **Ubicación Canónica de Seeds:**
   Todos los datos maestros geográficos, de catálogos y de configuración se alojan exclusivamente en [`src/database/seeds/`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/database/seeds) y se gestionan mediante herramientas dedicadas:
   - Runner: `pnpm run seed:geo` ([`scripts/seed-geo.ts`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/scripts/seed-geo.ts))
   - Validador: `pnpm run seed:geo:validate` ([`scripts/validate-geo-seed.ts`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/scripts/validate-geo-seed.ts))
2. **Idempotencia Obligatoria:**
   Todo script de seed debe ser estrictamente idempotente utilizando `ON CONFLICT (id) DO UPDATE` o `ON CONFLICT DO NOTHING`.
3. **Cero Dependencia de ORM:**
   El seed maestro de departamentos y distritos se ejecuta mediante SQL puro parametrizado, garantizando que un fallo o cambio en los modelos de TypeORM no bloquee la carga territorial del país.

---

## 5. Estrategia de Recuperación: `migration:revert` vs `pg_restore`

Para evitar pérdidas de datos en ambientes compartidos y saber exactamente cómo actuar ante un fallo de despliegue, los ingenieros deben seguir el siguiente marco de decisión:

```
                              ┌────────────────────────┐
                              │ Fallo o Necesidad de   │
                              │ Regresión en BD        │
                              └───────────┬────────────┘
                                          │
                                          ▼
                         ¿En qué entorno ocurrió el fallo?
                                   /             \
                       [Desarrollo Local]    [QA, Staging o Producción]
                                 │                        │
                                 ▼                        ▼
                ¿Existen datos de negocio         ¿Fallo durante despliegue
               destruidos o irrecuperables?         o corrupción de datos?
                     /                \                   │
                  [No]                [Sí]                ▼
                   │                   │          ┌───────────────────────┐
                   ▼                   ▼          │ MANDATORIO:           │
        ┌─────────────────────┐ ┌───────────────┐ │ Procedimiento DR     │
        │ pnpm migration:revert│ │ pg_restore /  │ │ pg_restore            │
        │ (Deshacer último    │ │ db:clean      │ │ desde Backup Oficial  │
        │ DDL en desarrollo)  │ │ Clean Slate   │ └───────────────────────┘
        └─────────────────────┘ └───────────────┘
```

### 5.1. Matriz de Decisión Operacional

| Criterio | `npx typeorm migration:revert` | Restauración Física (`pg_restore`) |
| :--- | :--- | :--- |
| **Entorno Permitido** | **Únicamente Desarrollo Local**. | **QA, Pre-Producción, Staging y Producción**. |
| **Naturaleza del Fallo** | Error de sintaxis en DDL, nombre de columna incorrecto o índice mal definido antes de compartir la rama. | Falla de migración con pérdida de datos, timeout de lock (`ExclusiveLock`), o inconsistencia post-despliegue. |
| **Impacto en Datos** | Seguro sólo si la tabla está vacía o el `down()` no hace `DROP TABLE` / `DROP COLUMN`. | Recupera la base completa al punto de snapshot inmediatamente anterior a la intervención. |
| **Riesgo Residual** | Alto riesgo de pérdida si el `down()` elimina tablas pobladas. | Cero pérdida si se ejecutó el backup preventivo (`BE-DB-06`). |
| **Procedimiento SOP** | Ejecución directa en terminal: `pnpm migration:revert`. | Seguir [`Disaster_Recovery_Procedural_Guide.md`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/documents/Disaster_Recovery_Procedural_Guide.md). |

### 5.2. Protocolo para Ambientes Compartidos (Producción / QA)

1. **PROHIBIDO ejecutar `migration:revert` en Producción:**
   En producción, el método `down()` suele ejecutar `DROP COLUMN` o `DROP TABLE`, lo cual destruye datos transaccionales históricos de forma irreversible.
2. **Estrategia Roll-Forward Preferida:**
   Si una migración falló pero no corrompió datos críticos, la vía prioritaria es generar un parche correctivo inmediato mediante una **nueva migración hacia adelante**.
3. **Restauración con `pg_restore` (Punto de Retorno):**
   Si la migración en producción dejó la base de datos en estado inconsistente, se activa de inmediato el protocolo de Disaster Recovery:
   ```bash
   # 1. Terminación de conexiones activas
   SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'ecommerce_db' AND pid <> pg_backend_pid();

   # 2. Restauración desde backup pre-migración (formato custom)
   pg_restore -h $DB_HOST -p $DB_PORT -U $DB_USERNAME -d ecommerce_db --clean --if-exists -v "backups/pre_migration_backup.dump"
   ```

---

## 6. Resumen de Reglas de Cumplimiento Inmediato

1. **Nunca editar una migración vieja:** Generar siempre un nuevo archivo con el timestamp actual.
2. **Nombrar siempre las restricciones explícitamente:** Usar prefijos `pk_`, `fk_`, `uq_`, `chk_` e `idx_`.
3. **No mezclar seeds con migraciones:** Los seeds viven en `src/database/seeds/` y se corren mediante scripts idempotentes.
4. **Verificar `synchronize: false`:** Ningún entorno debe tener habilitada la sincronización automática de TypeORM.
5. **Registrar la versión canónica:** Tras cada despliegue que altere la arquitectura, certificar el estado con `pnpm db:baseline -- --apply --target-version <versión>`.
