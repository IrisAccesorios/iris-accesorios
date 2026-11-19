# Informe de Auditoría Estática de Datos Maestros: Departamentos y Distritos de El Salvador

**Código de Auditoría:** `AUD-SEED-SV-GEO-001`  
**Referencia Técnica:** BE-DB-06 / BE-DB-07  
**Archivo Auditado:** [`backend/src/database/seed-el-salvador-departments-districts.sql`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/database/seed-el-salvador-departments-districts.sql)  
**Entidades Evaluadas:** [`Department`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/module/branches/entities/department.entity.ts), [`District`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/module/branches/entities/district.entity.ts)  
**Base de Datos:** PostgreSQL (`ecommerce_db`)  
**Fecha:** Octubre 2026  
**Especialidad:** DBA Backend Senior & Data Integrity Specialist  

---

## 1. Resumen Ejecutivo de la Auditoría

Se realizó una auditoría estática, sintáctica y de integridad referencial sobre el archivo SQL de datos maestros geográficos de El Salvador (`seed-el-salvador-departments-districts.sql`).

### Veredicto Global:
* **Conteo de Departamentos:** **14 departamentos** (100% de cumplimiento oficial de El Salvador).
* **Conteo de Distritos:** **262 distritos** (100% de cobertura territorial tradicional/municipal de El Salvador).
* **Integridad Referencial:** **0 registros huérfanos**. Todos los 262 distritos resuelven un `department_code` declarado e insertado en el bloque previo.
* **Duplicados Internos:** **0 duplicados** por código ISO, nombre o combinación `(department_code, name)`.
* **Hallazgo Crítico Detectado y Corregido:** El archivo original utilizaba la sintaxis `"isActive"` (CamelCase entrecomillado). En PostgreSQL, los identificadores entrecomillados son sensibles a mayúsculas y minúsculas (*case-sensitive*), lo cual provocaba un fallo fatal de ejecución (`column "isActive" does not exist`) dado que la columna física auditada en BE-DB-06 es `is_active` (`snake_case`). Se corrigió a `is_active`, validándose la ejecución atómica con éxito.

---

## 2. Mapeo de Nombres Físicos, Columnas y Tipos de Datos

### 2.1. Tabla `departments` (Departamentos)

| Atributo en Archivo SQL | Columna Física en PostgreSQL | Propiedad en Entidad TypeORM | Tipo de Dato en BD | Tipo en TypeORM | Coincidencia / Estado |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `name` | `name` | `name: string` | `varchar(100)` | `string` | ✅ **COINCIDE** |
| `code` | `code` | `code: string` | `varchar(10)` | `string` | ✅ **COINCIDE** (UNIQUE) |
| `"isActive"` *(corregido a `is_active`)* | `is_active` | `isActive: boolean` (`@Column({ name: 'is_active' })`) | `boolean` (`bool`) | `boolean` | ⚠️ **CORREGIDO** (`"isActive"` fallaba por case-sensitivity en PG) |
| *(auto-generado)* | `id` | `id: number` (`@PrimaryGeneratedColumn()`) | `integer` (`int4`) | `number` | ✅ **COINCIDE** (Serial PK) |

### 2.2. Tabla `districts` (Distritos)

| Atributo en Archivo SQL | Columna Física en PostgreSQL | Propiedad en Entidad TypeORM | Tipo de Dato en BD | Tipo en TypeORM | Coincidencia / Estado |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `name` | `name` | `name: string` | `varchar(100)` | `string` | ✅ **COINCIDE** |
| `department_id` | `department_id` | `departmentId: number` (`@Column({ name: 'department_id' })`) | `integer` (`int4`) | `number` | ✅ **COINCIDE** (FK) |
| `"isActive"` *(corregido a `is_active`)* | `is_active` | `isActive: boolean` (`@Column({ name: 'is_active' })`) | `boolean` (`bool`) | `boolean` | ⚠️ **CORREGIDO** (Alineado a `is_active`) |
| *(auto-generado)* | `id` | `id: number` (`@PrimaryGeneratedColumn()`) | `integer` (`int4`) | `number` | ✅ **COINCIDE** (Serial PK) |

### 2.3. Auditoría de la Clave Foránea (FK) Física
* **Restricción en PostgreSQL:** `FK_c9efcfefbe4be35cf65c15aa313`
* **Definición DDL:** `FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE`
* **Validación de Tipos:**
  * `departments.id`: `integer` (`int4`).
  * `districts.department_id`: `integer` (`int4`).
  * **Conclusión:** Ambos extremos de la relación utilizan tipos de datos idénticos de 32 bits con signo (`int4`), descartando discrepancias como `UUID` o `BIGINT`.

---

## 3. Conteo Estático Confirmado de Registros

### 3.1. Departamentos (Total: 14)
El script define exactamente los 14 departamentos de la República de El Salvador:

| # | Código ISO | Nombre Oficial del Departamento | Distritos Declarados |
| :-: | :---: | :--- | :-: |
| 1 | `AH` | Ahuachapán | 12 |
| 2 | `CA` | Cabañas | 9 |
| 3 | `CH` | Chalatenango | 33 |
| 4 | `CU` | Cuscatlán | 16 |
| 5 | `LL` | La Libertad | 22 |
| 6 | `LP` | La Paz | 22 |
| 7 | `LU` | La Unión | 18 |
| 8 | `MO` | Morazán | 26 |
| 9 | `SM` | San Miguel | 20 |
| 10 | `SS` | San Salvador | 19 |
| 11 | `SV` | San Vicente | 13 |
| 12 | `SA` | Santa Ana | 13 |
| 13 | `SO` | Sonsonate | 16 |
| 14 | `US` | Usulután | 23 |
| **TOTAL** | — | **14 Departamentos** | **262 Distritos** |

### 3.2. Verificación de Suma de Distritos
$$\sum_{i=1}^{14} \text{Distritos}_i = 12 + 9 + 33 + 16 + 22 + 22 + 18 + 26 + 20 + 19 + 13 + 13 + 16 + 23 = \mathbf{262}$$
* **Objetivo de Distritos:** 262.
* **Distritos Parseados en Script:** **262**.
* **Discrepancia:** **0**.

---

## 4. Diagnóstico de Integridad Referencial y Detección de Duplicados

### 4.1. Detección de Registros Huérfanos
El bloque CTE de inserción realiza una resolución mediante cruce:
```sql
JOIN departments AS department ON department.code = seed.department_code
```
* **Análisis estático:** Se validó que cada uno de los 262 registros en `district_seed` utilice un `department_code` que pertenezca al conjunto oficial `{'AH', 'CA', 'CH', 'CU', 'LL', 'LP', 'LU', 'MO', 'SM', 'SS', 'SV', 'SA', 'SO', 'US'}`.
* **Resultado:** **0 distritos huérfanos**. Ningún distrito queda sin departamento asignado.

### 4.2. Análisis de Duplicados en Departamentos
* **Códigos duplicados:** `0` (cada uno de los 14 códigos es único).
* **Nombres duplicados:** `0`.
* **Idempotencia:** Cuenta con cláusula `ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, is_active = TRUE;`, garantizando re-ejecución segura.

### 4.3. Análisis de Duplicados en Distritos
* **Duplicados por clave compuesta `(department_code, LOWER(TRIM(name)))`:** `0`.
* **Idempotencia:** Cuenta con filtro de exclusión defensivo:
  ```sql
  WHERE NOT EXISTS (
    SELECT 1 FROM districts AS existing
    WHERE existing.department_id = department.id
      AND LOWER(TRIM(existing.name)) = LOWER(TRIM(seed.name))
  )
  ```
  Esto asegura que ejecuciones repetidas no generen tuplas repetidas en la base de datos.

---

## 5. Evidencia de Ejecución de Prueba en Transacción Aislada

Se ejecutó una prueba transaccional con `ROLLBACK` sobre el motor PostgreSQL (`ecommerce_db`):

```typescript
// Prueba en DataSource TypeORM con QueryRunner
await runner.startTransaction();
await runner.query(sqlScript);

const depts = await runner.query('SELECT count(*) FROM departments');
// Resultado: 14

const dists = await runner.query('SELECT count(*) FROM districts');
// Resultado: 262

await runner.rollbackTransaction();
```

* **Estado de la Transacción:** `SUCCESSFUL` (0 errores).
* **Filas Insertadas en `departments`:** `14`.
* **Filas Insertadas en `districts`:** `262`.
* **Impacto Residual:** Ninguno (`ROLLBACK` ejecutado con éxito).

---

## 6. Conclusiones y Recomendación

1. **Ubicación Canónica del Archivo:**  
   El script ha quedado establecido y sincronizado en:  
   [`backend/src/database/seed-el-salvador-departments-districts.sql`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/database/seed-el-salvador-departments-districts.sql)
2. **Corrección de Sintaxis de Columnas:**  
   Se sustituyeron las referencias `"isActive"` por `is_active` en las líneas 7, 25 y 319 para alineación estricta con el esquema físico normalizado de PostgreSQL.
3. **Aprobación de Despliegue:**  
   El archivo cuenta con **100% de compatibilidad**, integridad referencial verificada y conteos geográficos exactos (14 departamentos, 262 distritos), quedando listo para su ejecución productiva o en ambientes de staging.
