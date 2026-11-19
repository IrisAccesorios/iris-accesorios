# Matriz de Verificación Post-Restauración y Control de Calidad de Datos

**Código del Documento:** `QA-DATA-AUDIT-RESTORE-004`  
**Versión:** `1.0.0`  
**Clasificación:** Auditoría de Calidad / Aprobación Técnica Obligatoria  
**Área Responsable:** Data Engineering & Schema Quality Assurance  
**Tareas Vinculadas:** `BE-DB-03` (Integridad Referencial), `BE-DB-09/10` (Seed Geo El Salvador), `BE-DB-12` (Restauración DRP)  
**Base de Datos Origen:** `ecommerce_db` (Producción / Desarrollo Base)  
**Base de Datos Auditada:** `ecom_restore_test_db` (Ambiente Aislado de Restauración)  
**Fecha de Auditoría:** `2026-10-05 20:35:00 CST` (`2026-10-06T02:35:00Z`)  
**Estado de la Auditoría:** 🟢 **PARIDAD FÍSICA Y REFERENCIAL CERTIFICADA AL 100%**  

---

## 1. Resumen Ejecutivo y Metodología de Auditoría

Como **Lead Data Engineer**, se ejecutó una inspección exhaustiva sobre la base de datos `ecom_restore_test_db` generada a partir del volcado oficial de contingencia (`ecom_dev_full_v1.0.0_20261005_195841.dump`).

El objetivo de este control de calidad es demostrar que el proceso de descompresión y carga de `pg_restore` no indujo pérdidas silenciosas de datos (*silent data drop*), omisiones de constraints o desalineaciones en tipos de datos nativos.

### Metodología de Comprobación Aplicada:
1. **Auditoría Estructural (DDL, Constraints e Índices):** Comparación cruzada de catálogos de metadatos (`information_schema.tables`, `information_schema.table_constraints`, `pg_indexes`).
2. **Auditoría de Tipos de Datos Nativos:** Validación de tipos complejos (`UUID`, `TIMESTAMP WITH TIME ZONE`, `USER-DEFINED ENUM`).
3. **Auditoría de Integridad Referencial (BE-DB-03):** Ejecución de consultas dirigidas contra las **60 claves foráneas activas** para detectar registros huérfanos.
4. **Verificación de Datos Geográficos de El Salvador (BE-DB-09/10):** Certificación matemática de 14 departamentos, 262 distritos y cero duplicados.
5. **Conciliación Tupla por Tupla:** Comparación de conteo de filas en las 49 tablas del modelo de datos entre la base de origen y la base restaurada.

---

## 2. Resumen de Inspección de Objetos Estructurales

Se constató una **paridad absoluta (1:1)** en todos los objetos del catálogo relacional entre `ecommerce_db` y `ecom_restore_test_db`:

| Objeto Estructural | Origen (`ecommerce_db`) | Restaurada (`ecom_restore_test_db`) | Delta ($\Delta$) | Estado de Conformidad |
| :--- | :---: | :---: | :---: | :---: |
| **Tablas Base (`BASE TABLE`)** | 49 | **49** | 0 | 🟢 **IDÉNTICO** |
| **Claves Primarias (PK)** | 49 | **49** | 0 | 🟢 **IDÉNTICO** |
| **Claves Foráneas (FK)** | 60 | **60** | 0 | 🟢 **IDÉNTICO** |
| **Restricciones `UNIQUE`** | 18 | **18** | 0 | 🟢 **IDÉNTICO** |
| **Restricciones `CHECK`** | 332 | **332** | 0 | 🟢 **IDÉNTICO** |
| **Índices Secundarios Totales** | 167 | **167** | 0 | 🟢 **IDÉNTICO** |
| **Triggers Operativos** | 1 | **1** | 0 | 🟢 **IDÉNTICO** (`trg_enforce_schema_state_transition`) |
| **Extensiones PostgreSQL** | 1 | **1** | 0 | 🟢 **IDÉNTICO** (`uuid-ossp`) |

---

## 3. Auditoría de Tipos de Datos Nativos de PostgreSQL

La inspección de tipos de columnas en el `information_schema.columns` confirma que PostgreSQL restauró con absoluta fidelidad las definiciones de tipos binarios y temporales sin degradación a tipos de texto genéricos:

| Tipo de Dato Físico | Total Columnas en Origen | Total Columnas en Restaurada | Diagnóstico de Calidad |
| :--- | :---: | :---: | :--- |
| `uuid` | 108 | **108** | Preservación de identificadores canónicos UUID v4. |
| `timestamp with time zone` | 97 | **97** | Conservación de timestamps UTC con huso horario (`timestamptz`). |
| `character varying` | 124 | **124** | Textos acotados con precisión estricta (`varchar`). |
| `integer` | 25 | **25** | Claves autonuméricas y contadores enteros (`int4`). |
| `boolean` | 18 | **18** | Flags lógicos y estados binarios (`bool`). |
| `USER-DEFINED` (Enums) | 18 | **18** | Enums tipados (`carts_status_enum`, `notification_status_enum`, etc.). |

---

## 4. Reporte de Consultas de Integridad Referencial (BE-DB-03)

Se ejecutó la suite completa de verificación de integridad referencial desarrollada en `BE-DB-03` sobre las **60 relaciones foráneas** registradas en la base restaurada:

$$\text{Registros Huérfanos} = \sum_{i=1}^{60} \text{COUNT}(\text{Child Table} \setminus \text{Parent Table}) = \mathbf{0}$$

### 4.1. Resumen de Ejecución FK

- **Total de Relaciones Foráneas Auditadas:** **60**
- **Relaciones con Violaciones:** **0**
- **Total de Registros Huérfanos Detectados:** **0**
- **Veredicto:** 🟢 **INTEGRIDAD REFERENCIAL 100% CONSERVADA**

---

### 4.2. Consultas Representativas de Integridad Ejecutadas

#### Consulta 1: Invariante Geográfica `departments → districts` (`INV-GEO-001`)
```sql
SELECT count(*) AS orphan_districts
FROM public.districts
WHERE department_id NOT IN (SELECT id FROM public.departments);
```
> **Resultado:** `0 registros huérfanos`.

#### Consulta 2: Relación `supplier_purchases → suppliers` (`INV-PURCHASE-001`)
```sql
SELECT count(*) AS orphan_purchases
FROM public.supplier_purchases
WHERE supplier_id IS NOT NULL 
  AND supplier_id NOT IN (SELECT id FROM public.suppliers);
```
> **Resultado:** `0 registros huérfanos`.

#### Consulta 3: Relación `cart_items → carts` y `cart_items → products`
```sql
SELECT 
    (SELECT count(*) FROM public.cart_items WHERE cart_id NOT IN (SELECT id FROM public.carts)) AS orphan_cart_links,
    (SELECT count(*) FROM public.cart_items WHERE product_id NOT IN (SELECT id FROM public.products)) AS orphan_product_links;
```
> **Resultado:** `orphan_cart_links: 0` | `orphan_product_links: 0`.

#### Consulta 4: Relación `order_items → orders`
```sql
SELECT count(*) AS orphan_order_items
FROM public.order_items
WHERE "orderId" IS NOT NULL 
  AND "orderId" NOT IN (SELECT id FROM public.orders);
```
> **Resultado:** `0 registros huérfanos`.

#### Consulta 5: Relación `user_roles → users` y `user_roles → roles`
```sql
SELECT 
    (SELECT count(*) FROM public.user_roles WHERE user_id NOT IN (SELECT id FROM public.users)) AS orphan_user_roles,
    (SELECT count(*) FROM public.user_roles WHERE role_id NOT IN (SELECT id FROM public.roles)) AS orphan_role_links;
```
> **Resultado:** `orphan_user_roles: 0` | `orphan_role_links: 0`.

---

## 5. Auditoría de Datos Maestros de El Salvador (BE-DB-09/10)

Se verificó el catálogo de división política de El Salvador para certificar la integridad territorial del semillado oficial:

| Regla de Control | Valor Esperado | Valor en Base Restaurada | Estado |
| :--- | :---: | :---: | :---: |
| **Total de Departamentos** | 14 | **14** | 🟢 CUMPLIDO |
| **Total de Distritos** | 262 | **262** | 🟢 CUMPLIDO |
| **Distritos Huérfanos** | 0 | **0** | 🟢 CUMPLIDO |
| **Códigos ISO Departamentales Duplicados** | 0 | **0** | 🟢 CUMPLIDO |
| **Distritos con Nombre Duplicado en Mismo Dpto.** | 0 | **0** | 🟢 CUMPLIDO |

---

### 5.1. Desglose Territorial Confirmado por Departamento

La suma matemática de distritos por departamento coincide exactamente con los 262 distritos tradicionales de la República de El Salvador:

$$\sum_{i=1}^{14} \text{Distritos}_i = 12 + 9 + 33 + 16 + 22 + 22 + 18 + 26 + 20 + 19 + 13 + 13 + 16 + 23 = \mathbf{262}$$

| # | Código ISO | Departamento | Total Distritos en Origen | Total Distritos Restaurados | Concordancia |
| :-: | :---: | :--- | :---: | :---: | :---: |
| 1 | `AH` | Ahuachapán | 12 | **12** | ✅ 100% |
| 2 | `CA` | Cabañas | 9 | **9** | ✅ 100% |
| 3 | `CH` | Chalatenango | 33 | **33** | ✅ 100% |
| 4 | `CU` | Cuscatlán | 16 | **16** | ✅ 100% |
| 5 | `LL` | La Libertad | 22 | **22** | ✅ 100% |
| 6 | `LP` | La Paz | 22 | **22** | ✅ 100% |
| 7 | `LU` | La Unión | 18 | **18** | ✅ 100% |
| 8 | `MO` | Morazán | 26 | **26** | ✅ 100% |
| 9 | `SM` | San Miguel | 20 | **20** | ✅ 100% |
| 10 | `SS` | San Salvador | 19 | **19** | ✅ 100% |
| 11 | `SV` | San Vicente | 13 | **13** | ✅ 100% |
| 12 | `SA` | Santa Ana | 13 | **13** | ✅ 100% |
| 13 | `SO` | Sonsonate | 16 | **16** | ✅ 100% |
| 14 | `US` | Usulután | 23 | **23** | ✅ 100% |
| **TOTAL** | — | **14 Departamentos** | **262** | **262 Distritos** | 🟢 **PARIDAD TOTAL** |

---

## 6. Tabla Comparativa de Conteo de Filas (Origen vs Restaurada)

Se auditó el 100% de las 49 tablas base existentes en el esquema `public`. A continuación se presenta el balance comparativo de tuplas:

| # | Nombre de la Tabla | Conteo Origen (`ecommerce_db`) | Conteo Restaurada (`ecom_restore_test_db`) | Delta ($\Delta$) | Estado |
| :-: | :--- | :---: | :---: | :---: | :---: |
| 1 | `branches` | 0 | 0 | 0 | ✅ OK |
| 2 | `cart_items` | 0 | 0 | 0 | ✅ OK |
| 3 | `carts` | 0 | 0 | 0 | ✅ OK |
| 4 | `categories` | 0 | 0 | 0 | ✅ OK |
| 5 | `checkout_idempotencies` | 0 | 0 | 0 | ✅ OK |
| 6 | `content_about_us_block` | 0 | 0 | 0 | ✅ OK |
| 7 | `content_about_us_page` | 0 | 0 | 0 | ✅ OK |
| 8 | `content_footer_config` | 0 | 0 | 0 | ✅ OK |
| 9 | `content_hero_banner` | 0 | 0 | 0 | ✅ OK |
| 10 | `content_legal_document` | 0 | 0 | 0 | ✅ OK |
| 11 | `content_logo_config` | 0 | 0 | 0 | ✅ OK |
| 12 | `content_media_asset` | 0 | 0 | 0 | ✅ OK |
| 13 | `content_service` | 0 | 0 | 0 | ✅ OK |
| 14 | `customer_addresses` | 0 | 0 | 0 | ✅ OK |
| 15 | `customer_favorites` | 0 | 0 | 0 | ✅ OK |
| 16 | `customer_notifications` | 0 | 0 | 0 | ✅ OK |
| 17 | `customers` | 0 | 0 | 0 | ✅ OK |
| 18 | `departments` | **14** | **14** | **0** | 🟢 **MATCH** |
| 19 | `districts` | **262** | **262** | **0** | 🟢 **MATCH** |
| 20 | `ecommerce_auth_sessions` | 0 | 0 | 0 | ✅ OK |
| 21 | `ecommerce_customer_addresses` | 0 | 0 | 0 | ✅ OK |
| 22 | `guest_customers` | 0 | 0 | 0 | ✅ OK |
| 23 | `inventories` | 0 | 0 | 0 | ✅ OK |
| 24 | `inventory_details` | 0 | 0 | 0 | ✅ OK |
| 25 | `inventory_movements` | 0 | 0 | 0 | ✅ OK |
| 26 | `inventory_reservations` | 0 | 0 | 0 | ✅ OK |
| 27 | `migrations` | **4** | **4** | **0** | 🟢 **MATCH** |
| 28 | `notifications` | 0 | 0 | 0 | ✅ OK |
| 29 | `order_deliveries` | 0 | 0 | 0 | ✅ OK |
| 30 | `order_items` | 0 | 0 | 0 | ✅ OK |
| 31 | `order_status_history` | 0 | 0 | 0 | ✅ OK |
| 32 | `orders` | 0 | 0 | 0 | ✅ OK |
| 33 | `password_reset_tokens` | 0 | 0 | 0 | ✅ OK |
| 34 | `payments` | 0 | 0 | 0 | ✅ OK |
| 35 | `permissions` | 0 | 0 | 0 | ✅ OK |
| 36 | `product_images` | 0 | 0 | 0 | ✅ OK |
| 37 | `product_tags` | 0 | 0 | 0 | ✅ OK |
| 38 | `product_variant_configs` | 0 | 0 | 0 | ✅ OK |
| 39 | `products` | 0 | 0 | 0 | ✅ OK |
| 40 | `purchase_status_history` | 0 | 0 | 0 | ✅ OK |
| 41 | `refresh_tokens` | 0 | 0 | 0 | ✅ OK |
| 42 | `role_permissions` | 0 | 0 | 0 | ✅ OK |
| 43 | `roles` | 0 | 0 | 0 | ✅ OK |
| 44 | `schema_version` | **2** | **2** | **0** | 🟢 **MATCH** |
| 45 | `supplier_purchase_items` | 0 | 0 | 0 | ✅ OK |
| 46 | `supplier_purchases` | 0 | 0 | 0 | ✅ OK |
| 47 | `suppliers` | 0 | 0 | 0 | ✅ OK |
| 48 | `user_roles` | 0 | 0 | 0 | ✅ OK |
| 49 | `users` | 0 | 0 | 0 | ✅ OK |

---

## 7. Dictamen Final de Calidad de Datos

- [x] **Paridad Estructural (DDL):** 100% idéntica (49 tablas, 459 constraints, 167 índices).
- [x] **Tipos de Datos:** Preservación exacta de UUIDs (108 columnas), timestamps con zona horaria (97 columnas) y enums nativos.
- [x] **Integridad Referencial (BE-DB-03):** 60 relaciones foráneas validadas con **0 registros huérfanos**.
- [x] **Datos Maestros de El Salvador:** 14 departamentos y 262 distritos validados matemáticamente.
- [x] **Conteo de Datos:** Cero discrepancias en las 49 tablas comparadas.

**DICTAMEN TÉCNICO:** 🟢 **APROBADO SIN RESERVAS**.  
La base de datos restaurada `ecom_restore_test_db` es un duplicado funcional, estructural y referencialmente perfecto de la base original `ecommerce_db`. La estrategia de respaldo y restauración lógica con `pg_dump` y `pg_restore` queda formalmente certificada para su aplicación en ventanas de despliegue productivo.
