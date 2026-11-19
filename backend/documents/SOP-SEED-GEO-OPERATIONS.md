# Manual de Procedimientos Operativos (SOP): Carga y Gobernanza de Datos Maestros de El Salvador

**Código de Procedimiento:** `SOP-OPS-SEED-GEO-001`  
**Área:** DevOps, Arquitectura de Datos y Gobernanza CI/CD  
**Sistema:** Backend NestJS + PostgreSQL (`ecommerce_db`)  
**Módulo:** Geografía y Ubicaciones (Departamentos y Distritos de El Salvador)  
**Versión:** 1.0.0  
**Fecha:** Octubre 2026  
**Clasificación:** Operacional / Estándar de Ingeniería  

---

## 1. Propósito y Alcance

Este documento define la arquitectura física estandarizada, las políticas de gobernanza ambiental, los comandos operacionales y los protocolos de validación post-carga para el catálogo maestro territorial de la República de El Salvador (14 departamentos y 262 distritos).

---

## 2. Ubicación Estándar y Comandos del Proyecto

### 2.1. Arquitectura de Archivos Estandarizada
El archivo SQL de seed ha sido reubicado y consolidado en la ruta canónica del proyecto:
📁 [`backend/src/database/seeds/seed-el-salvador-departments-districts.sql`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/database/seeds/seed-el-salvador-departments-districts.sql)

### 2.2. Comandos CLI Integrados en `package.json`

| Comando | Script Subyacente | Propósito | Entornos Habilitados |
| :--- | :--- | :--- | :--- |
| `pnpm run seed:geo` | [`scripts/seed-geo.ts`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/scripts/seed-geo.ts) | Ejecuta la carga masiva transaccional e idempotente de los 14 departamentos y 262 distritos. | Desarrollo, QA, Staging (Producción requiere flag) |
| `pnpm run seed:geo:validate` | [`scripts/validate-geo-seed.ts`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/scripts/validate-geo-seed.ts) | Ejecuta la suite de 6 pruebas automatizadas de integridad, conteos y unicidad post-carga (código de salida `0` o `1`). | CI/CD, QA, Auditoría, Staging, Producción |
| `pnpm run db:setup` | `migration:run && seed && seed:geo` | Pipeline completo de inicialización para ambientes limpios de desarrollo. | Desarrollo, Staging |

---

## 3. Matriz de Gobernanza y Reglas de Ejecución por Entorno

```mermaid
graph TD
    A[Inicio: pnpm run seed:geo] --> B{¿NODE_ENV === 'production'?}
    B -- Sí --> C{¿Incluye flag --force-production?}
    C -- No --> D[❌ BLOQUEO DE SEGURIDAD: Abortar Inmediatamente]
    C -- Sí --> E[Ejecutar Pre-flight Checks]
    B -- No --> E
    E --> F{¿Existen tablas departments y districts?}
    F -- No --> G[❌ ERROR: Requiere pnpm migration:run primero]
    F -- Sí --> H[Ejecutar SQL en Transacción Atómica]
    H --> I[Verificar Conteos 14 / 262]
    I --> J[Ejecución Exitosa]
```

### Reglas Clave:
1. **Entornos de Desarrollo Local y Feature Branches:**  
   * La ejecución es libre y segura en cualquier momento.
   * Al ser 100% idempotente (`ON CONFLICT DO UPDATE`), re-ejecutarlo no altera claves primarias ni duplica tuplas.
2. **Pipelines de Integración Continua (CI / Testing E2E):**  
   * Debe ejecutarse como paso posterior a `pnpm migration:run`.
   * El paso siguiente obligado en el pipeline debe ser `pnpm run seed:geo:validate`. Si la validación falla (exit code 1), el build de CI debe cancelarse de inmediato.
3. **Entorno de Producción:**  
   * **Bloqueo por Defecto:** Si `NODE_ENV=production`, el script CLI aborta la ejecución inmediatamente a menos que se invoque con el flag explícito:
     ```bash
     pnpm run seed:geo -- --force-production
     ```
   * Nunca debe incluirse en scripts de inicio automático del contenedor (`ENTRYPOINT` / `CMD` en Dockerfile).

---

## 4. Consultas de Validación Post-Carga y Auditoría

Para comprobaciones directas desde clientes PostgreSQL (`psql`, DBeaver, PgAdmin), utilice la siguiente suite de consultas de auditoría:

```sql
-- ============================================================================
-- SUITE DE VALIDACIÓN POST-CARGA DE DATOS MAESTROS (EL SALVADOR)
-- ============================================================================

-- 1. Verificación de Conteos Exactos (Esperado: 14 y 262)
SELECT 
    (SELECT COUNT(*) FROM departments) AS total_departamentos, -- Debe ser 14
    (SELECT COUNT(*) FROM districts) AS total_distritos;       -- Debe ser 262

-- 2. Detección de Registros Huérfanos en Distritos (Esperado: 0)
SELECT 
    CASE 
        WHEN COUNT(*) = 0 THEN '🟢 OK: Cero huérfanos'
        ELSE '🔴 FAIL: Se encontraron ' || COUNT(*) || ' distritos huérfanos'
    END AS diagnostico_huerfanos
FROM districts
WHERE department_id NOT IN (SELECT id FROM departments);

-- 3. Verificación de Unicidad en Códigos de Departamento (Esperado: 0 duplicados)
SELECT code, COUNT(*) AS ocurrencias
FROM departments
GROUP BY code
HAVING COUNT(*) > 1;

-- 4. Verificación de Unicidad de Distritos por Departamento (Esperado: 0 duplicados)
SELECT department_id, LOWER(TRIM(name)) AS distrito_normalizado, COUNT(*) AS ocurrencias
FROM districts
GROUP BY department_id, LOWER(TRIM(name))
HAVING COUNT(*) > 1;

-- 5. Distribución Oficial por Departamento
SELECT d.code, d.name AS departamento, COUNT(dst.id) AS total_distritos
FROM departments d
LEFT JOIN districts dst ON dst.department_id = d.id
GROUP BY d.id, d.code, d.name
ORDER BY d.id;
```

---

## 5. Requisitos Previos y Procedimientos de Limpieza Segura

### 5.1. Requisitos Previos de Ejecución
Antes de disparar el seed geográfico, la base de datos debe cumplir las siguientes pre-condiciones:
1. **Esquema Físico Aplicado:** La migración estructural canónica (`1790873923138-InitialSchema` o superior) debe estar ejecutada.
2. **Restricción de Integridad:** La clave foránea `FK_c9efcfefbe4be35cf65c15aa313` debe estar activa en `districts.department_id`.
3. **Índice Único en Distritos:** Debe existir el índice `uq_districts_department_id_name` para resolver los conflictos de clave compuesta `(department_id, name)`.

---

### 5.2. Procedimiento de Limpieza y Reset Seguro (Clean & Reset)

> [!CAUTION]
> **PELIGRO DE BORRADO EN CASCADA EN BASES DE DATOS COMPARTIDAS:**  
> Las tablas `ecommerce_customer_addresses` y `branches` tienen claves foráneas hacia `departments` y `districts`.  
> **NUNCA ejecute `TRUNCATE TABLE departments CASCADE;`** en una base de datos que contenga direcciones de clientes reales, órdenes o datos de negocio, ya que vaciará en cascada las tablas transaccionales de ventas y clientes.

#### Procedimiento A: Reset en Base de Datos de Pruebas Aislada / Desarrollo Local (Efímera)
Solo en entornos locales donde no existan datos transaccionales de producción:
```sql
-- ÚNICAMENTE EN LOCAL O TESTING EFÍMERO:
TRUNCATE TABLE public.districts, public.departments RESTART IDENTITY CASCADE;
```

#### Procedimiento B: Limpieza Segura en Entornos Compartidos o QA con Datos Transaccionales
Si ya existen direcciones de clientes o sucursales creadas en la base de datos de QA y se desea depurar distritos obsoletos o pruebas de seed:

```sql
-- 1. Desactivar distritos que no tengan relación transaccional en lugar de borrarlos
UPDATE districts
SET is_active = FALSE
WHERE id NOT IN (
    SELECT DISTINCT district_id FROM ecommerce_customer_addresses WHERE district_id IS NOT NULL
) AND id NOT IN (
    SELECT DISTINCT district_id FROM branches WHERE district_id IS NOT NULL
);

-- 2. Si se requiere borrado físico seguro (solo elimina distritos sin relaciones hijas):
DELETE FROM districts
WHERE id NOT IN (
    SELECT DISTINCT district_id FROM ecommerce_customer_addresses WHERE district_id IS NOT NULL
) AND id NOT IN (
    SELECT DISTINCT district_id FROM branches WHERE district_id IS NOT NULL
);
```

---

## 6. Integración en Pipelines de CI/CD (GitHub Actions / GitLab CI)

Ejemplo de paso en workflow de CI:

```yaml
- name: Inicializar y Validar Datos Maestros Geográficos
  run: |
    # 1. Ejecutar migraciones estructurales
    pnpm run migration:run

    # 2. Cargar departamentos y distritos de El Salvador
    pnpm run seed:geo

    # 3. Validar consistencia, conteos y unicidad
    pnpm run seed:geo:validate
```

Si el paso `pnpm run seed:geo:validate` detecta cualquier divergencia en los 14 departamentos o 262 distritos, el runner emitirá código de salida `1` y detendrá el despliegue automáticamente.
