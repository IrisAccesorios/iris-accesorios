# Top Products Catalog Aggregation Rules & Policy
**Enterprise Digital Transformation — Product Catalog & Omnichannel Analytics Architecture**  
**Role:** Principal Product Catalog & Analytics Architect (E-commerce & POS Systems)  
**Target Domain:** Commercial Performance, Ranking Aggregation, Variant Consolidation & Soft-Delete Governance  
**Target Endpoints & Contracts:** `GET /api/v1/dashboard/top-products` (`TopProductItemDto[]`), `DashboardOverviewResponseDto.topProducts`  
**Document Status:** OFFICIAL / RATIFIED ARCHITECTURAL SPECIFICATION  
**Version:** 1.0.0  
**Effective Date:** 2026-10-15  
**Canonical File Location:** `backend/documents/Top_Products_Catalog_Aggregation_Rules.md`  

---

## 1. Resumen Ejecutivo y Planteamiento del Problema

La tabla y ranking de **Productos Más Vendidos (*Top Products*)** constituye una de las herramientas analíticas más críticas para la toma de decisiones comerciales, abastecimiento de existencias (*replenishment*), fijación de precios y asignación de espacio en góndolas/vitrinas físicas y virtuales.

En un ecosistema omnicanal contemporáneo donde convergen la tienda virtual (E-commerce) y las terminales presenciales de punto de venta (POS), la agregación del rendimiento comercial enfrenta cuatro (4) riesgos estructurales de corrupción de datos:

1. **Contaminación por Renglones de Servicio:** Conceptos intangibles facturados (costos de envío, tarifas de instalación, armado de muebles, garantías extendidas o comisiones de pasarela) pueden figurar erróneamente en los primeros lugares del ranking de "productos", desvirtuando la visión de la demanda física de mercancías.
2. **Fragmentación por Variantes:** Si cada talla, color o configuración técnica (*SKU*) compite de forma independiente en lugar de consolidarse en su producto padre (*Master Product*), un artículo superventas puede dispersar su volumen en 10 renglones menores, desapareciendo del Top 10 general.
3. **Pérdida de Trazabilidad por Renombramiento (*Rebranding*):** Si el equipo de marketing actualiza el nombre comercial o la descripción de un producto en el catálogo, las ventas históricas no deben desligarse ni crear dos identidades analíticas separadas para el mismo artículo.
4. **Desaparición Histórica por Eliminación Lógica (*Soft-Delete Amnesia*):** Si un producto estrella es descatalogado y dado de baja lógicamente (`deleted_at IS NOT NULL`), las consultas estándar de base de datos que excluyen bajas lógicas borran retroactivamente las ventas reales devengadas en períodos pasados, falseando los reportes históricos.

Este documento establece las políticas mandatorias y la formulación técnica en PostgreSQL/TypeORM para garantizar la pureza, exactitud y consistencia temporal de la analítica de productos.

---

## 2. Modelo Ontológico de Entidades y Catálogo Omnicanal

La plataforma desacopla la definición comercial del producto, sus variantes físicas de inventario y los renglones transaccionales congelados al momento de la venta.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│             ARQUITECTURA DE ENTIDADES TRANSACCIONALES Y CATÁLOGO            │
└─────────────────────────────────────────────────────────────────────────────┘

 [ CATÁLOGO COMERCIAL ]                    [ ALMACÉN E INVENTARIO (Kardex) ]
 ┌─────────────────────────┐               ┌─────────────────────────────────┐
 │ Product ('products')    │ 1           1 │ Inventory ('inventories')       │
 │ - id (UUID, Inmutable)  │───────────────│ - id (UUID)                     │
 │ - commercial_name       │               │ - product_name                  │
 │ - sale_price            │               └────────────────┬────────────────┘
 │ - status, is_published  │                                │ 1
 │ - deleted_at (Nullable) │                                │
 └───────────┬─────────────┘                                │ M
             │ 1                                            ▼
             │                             ┌─────────────────────────────────┐
             │ M                           │ InventoryDetail                 │
 ┌───────────▼─────────────┐ 1           1 │ ('inventory_details')           │
 │ ProductVariantConfig    │───────────────│ - id (UUID)                     │
 │ ('product_variant_conf')│               │ - sku (Único: 'SHIRT-RED-M')    │
 │ - product_id (FK)       │               │ - size, color, stock, unit_cost │
 │ - inventory_detail_id   │               └─────────────────────────────────┘
 └─────────────────────────┘
             ▲
             │ Referencia comercial
             ▼
 [ LÍNEAS DE VENTA HISTÓRICAS ]
 ┌───────────────────────────────────────────────────────────────────────────┐
 │ OrderItem ('order_items')                                                 │
 │ - id (UUID)                                                               │
 │ - order_id (FK -> 'orders')                                               │
 │ - product_id (FK -> 'products.id') ===> CLAVE CANÓNICA DE AGRUPACIÓN      │
 │ - sku (Snapshot inmutable al vender)                                      │
 │ - quantity (Unidades vendidas)                                            │
 │ - unit_price, subtotal (Montos devengados congelados)                     │
 └───────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Matriz de Políticas Canónicas de Agregación

| Código | Dimensión | Directriz Vinculante | Justificación Operativa y Financiera |
| :--- | :--- | :--- | :--- |
| **POL-CAT-01** | **Exclusión de Servicios** | **Estricta exclusión de líneas `SERVICE`**. Solo califican mercancías físicas `PRODUCT`. | Los servicios (flete, armado, garantía) representan ingresos operacionales pero NO demanda de mercancía física ni rotación de catálogo. |
| **POL-CAT-02** | **Agrupación por Producto Padre** | **Agrupación canónica por `productId`** (`order_items.product_id`). Las variantes (tallas/colores) se consolidan. | Muestra el rendimiento global del artículo. Evita la fragmentación artificial de un producto líder entre sus múltiples tallas. |
| **POL-CAT-03** | **Preservación ante Renombres** | La identidad del producto se rige por su **UUID inmutable**. El nombre a mostrar prioriza el catálogo vivo y cae en snapshot si fue borrado. | Renombrar un artículo de "Playera Cuello V" a "T-Shirt Slim V" consolida todas las ventas bajo el nuevo nombre sin fracturar el historial. |
| **POL-CAT-04** | **Respeto a Bajas Lógicas (*Soft-Delete*)** | Las ventas de productos con `deleted_at IS NOT NULL` **DEBEN computarse** si ocurrieron en la ventana temporal auditada. | Cumple el Principio de Devengo NIIF 15. Una venta cobrada y entregada es un hecho contable inmutable, independientemente de que el producto se descatalogue después. |
| **POL-CAT-05** | **Cálculo de Stock en Tiempo Real** | El campo `currentStock` reporta la sumatoria viva de existencias (`inventory_details.stock`), o `0` si el producto está descatalogado. | Permite a los compradores y gerentes identificar si el producto más vendido requiere reposición urgente o está agotado (*Stock-out*). |
| **POL-CAT-06** | **Ordenamiento y Desempate Determinista** | Ordenamiento prioritario por `unitsSold DESC`, secundario por `revenueGenerated DESC`, y desempate por `productId ASC`. | Garantiza consistencia determinista en la paginación y previene saltos aleatorios en los resultados ante empates de unidades vendidas. |

---

## 4. Detalle de Políticas e Implementación Técnica

### 4.1. POL-CAT-01: Exclusión Estricta de Servicios e Intangibles

#### Definición de Dominios
* **`SalesLineKind.PRODUCT` (Mercancía Física):**
  - Artículos tangibles respaldados por una ficha en `inventories` / `inventory_details`.
  - Su venta descuenta existencias físicas en almacén y genera asientos de Costo de Ventas (COGS).
  - **Califican al 100% para el ranking de Top Products**.
* **`SalesLineKind.SERVICE` (Concepto Intangible):**
  - Fletes y envíos a domicilio (`delivery_cost` o renglones de transporte).
  - Mano de obra, servicios técnicos, armado e instalaciones en tienda física/POS.
  - Pólizas de garantía extendida o seguros.
  - **Quedan expresamente prohibidos y excluidos del ranking**.

#### Filtro SQL Canónico
Para determinar con certeza que un ítem es mercancía física y no un servicio:
```sql
-- Filtro de exclusión de servicios
WHERE (
  p.inventory_id IS NOT NULL 
  AND NOT (oi.sku ILIKE 'SERV-%' OR oi.sku ILIKE 'SRV-%')
  AND NOT (p.commercial_name ILIKE '%flete%' OR p.commercial_name ILIKE '%servicio%')
)
```

---

### 4.2. POL-CAT-02: Agrupación Canónica por `productId` (Consolidación de Variantes)

#### Problema de la Fragmentación de Variantes
Si un calzado deportivo tiene 5 tallas (38, 39, 40, 41, 42) y cada una vendió 20 unidades (total: 100 unidades del modelo):
* **Modelo Erróneo (Agrupar por SKU de Variante):** Cada talla figura con 20 unidades. Ninguna entra al Top 10 porque el umbral de corte es 25 unidades.
* **Modelo Canónico (Agrupar por `productId`):** El calzado figura con **100 unidades vendidas**, posicionándose como el producto número 1 en ventas.

#### Reglas de Consolidación
1. La clave primaria de agrupamiento en SQL es `order_items.product_id`.
2. Las cantidades vendidas se totalizan:
   $$\text{unitsSold} = \sum \text{order\_items.quantity}$$
3. Los ingresos devengados se totalizan:
   $$\text{revenueGenerated} = \sum \text{order\_items.subtotal}$$
4. El SKU representativo a mostrar en la tarjeta de producto se resuelve mediante:
   - El SKU base del producto padre si existe.
   - O el SKU de la variante con mayor volumen de venta dentro del período.

---

### 4.3. POL-CAT-03: Preservación de Renombres e Identidad Estable

#### Escenario de Rebranding
* **Fecha T1 (2026-09-01):** Se vende el producto `UUID-100` con el nombre `"Auriculares Pro v1"` (50 unidades).
* **Fecha T2 (2026-10-01):** Marketing actualiza el catálogo y renombra `UUID-100` a `"Audífonos Inalámbricos Pro Max"`.
* **Fecha T3 (2026-10-10):** Se venden 30 unidades bajo el nuevo nombre.
* **Consulta Mensual (Septiembre + Octubre):**
  - **Comportamiento Esperado:** Una sola fila para `UUID-100` con **80 unidades vendidas** y el nombre actualizado `"Audífonos Inalámbricos Pro Max"`.
  - **Anti-Patrón Prohibido:** Generar dos filas separadas en el ranking dividiendo las 50 unidades de las 30 unidades.

#### Regla de Resolución de Nombre
```sql
COALESCE(
  p.commercial_name,               -- 1. Nombre vivo en catálogo
  MAX(oi.sku),                     -- 2. Snapshot de SKU histórico si catálogo fue purgado
  'Producto Sin Nombre'            -- 3. Fallback de seguridad
) AS "productName"
```

---

### 4.4. POL-CAT-04: Gobernanza ante Bajas Lógicas (*Soft-Delete Resiliency*)

#### El Dilema de la Eliminación Lógica
En NestJS / TypeORM, la anotación `@DeleteDateColumn()` aplica por defecto una cláusula oculta `AND deleted_at IS NULL` en todas las consultas de entidad.
Si un producto tuvo 500 ventas en los primeros 10 días del mes y el día 15 fue descatalogado (`deleted_at = '2026-10-15 10:00:00'`), una consulta con `INNER JOIN Product` **borra las 500 ventas del reporte analítico**, provocando:
* Descuadre entre el ingreso total reportado en el Dashboard y la sumatoria del Top de Productos.
* Falta de trazabilidad fiscal y auditoría ante la junta directiva.

#### Directriz de Consulta SQL Obligatoria
1. La unión con la tabla `products` debe ser un `LEFT JOIN` que **no filtre por `deleted_at IS NULL`** para las órdenes devengadas históricamente.
2. Si el producto está eliminado (`p.deleted_at IS NOT NULL`):
   - Se debe incluir en el Top Products con sus ventas históricas exactas.
   - El campo `currentStock` debe ser `0` (ya que no hay inventario disponible para la venta activa).
   - El nombre se preserva a partir de los datos históricos.

---

## 5. Consulta SQL Canónica Optimizada para PostgreSQL

A continuación se define la consulta de alto rendimiento con Common Table Expressions (CTEs), preagregación libre de producto cartesiano y soporte para sucursales:

```sql
WITH eligible_orders AS (
  -- 1. Ventas aprobadas no canceladas devengadas dentro de la ventana UTC
  SELECT 
    o.id AS order_id
  FROM orders o
  INNER JOIN payments p ON p.order_id = o.id
  LEFT JOIN order_deliveries d ON d.order_id = o.id
  WHERE p.status = 'APPROVED'
    AND o.status != 'CANCELLED'
    AND p.approved_at IS NOT NULL
    AND p.approved_at >= $1 -- startUtc
    AND p.approved_at <  $2 -- endUtcExclusive
    AND ($3::uuid IS NULL OR d.branch_id = $3::uuid)
  GROUP BY o.id
),
product_sales_cte AS (
  -- 2. Filtrado estricto de mercancía física (Exclusión de Servicios)
  SELECT
    oi.product_id,
    COALESCE(SUM(oi.quantity), 0)::integer AS units_sold,
    COALESCE(SUM(oi.subtotal), 0)::numeric(14,2) AS revenue_generated,
    MAX(oi.sku) AS sample_sku
  FROM order_items oi
  INNER JOIN eligible_orders eo ON eo.order_id = oi.order_id
  LEFT JOIN products p ON p.id = oi.product_id
  WHERE oi.product_id IS NOT NULL
    -- Exclusión estricta de servicios (POL-CAT-01)
    AND (
      p.inventory_id IS NOT NULL 
      AND NOT (oi.sku ILIKE 'SERV-%' OR oi.sku ILIKE 'SRV-%')
    )
  GROUP BY oi.product_id
),
stock_per_product AS (
  -- 3. Stock vivo acumulado de todas las variantes activas del producto
  SELECT
    pvc.product_id,
    COALESCE(SUM(id.stock), 0)::integer AS current_stock
  FROM product_variant_configs pvc
  INNER JOIN inventory_details id ON id.id = pvc.inventory_detail_id
  GROUP BY pvc.product_id
)
SELECT
  ps.product_id AS "productId",
  COALESCE(p.commercial_name, ps.sample_sku, 'Producto No Identificado') AS "productName",
  COALESCE(ps.sample_sku, p.commercial_name) AS "sku",
  ps.units_sold AS "unitsSold",
  ps.revenue_generated::float AS "revenueGenerated",
  -- Si el producto fue eliminado lógicamente, su stock activo es 0
  CASE 
    WHEN p.deleted_at IS NOT NULL THEN 0
    ELSE COALESCE(spp.current_stock, 0)
  END AS "currentStock"
FROM product_sales_cte ps
-- LEFT JOIN permite traer productos que fueron eliminados lógicamente (POL-CAT-04)
LEFT JOIN products p ON p.id = ps.product_id
LEFT JOIN stock_per_product spp ON spp.product_id = ps.product_id
ORDER BY 
  ps.units_sold DESC,
  ps.revenue_generated DESC,
  ps.product_id ASC
LIMIT LEAST(COALESCE($4::integer, 10), 50); -- Anti-DoS limit (default 10, max 50)
```

---

## 6. Diagrama de Flujo del Pipeline Analítico de Productos

```mermaid
flowchart TD
    A[Ventas Devengadas en Período UTC] --> B{¿Orden Elegible?<br>Payment APPROVED & Order != CANCELLED}
    B -- NO --> C[Descartar Venta]
    B -- SÍ --> D[Extraer Líneas de Pedido order_items]
    
    D --> E{¿Es Mercancía Física?<br>p.inventory_id IS NOT NULL<br>AND sku NOT LIKE 'SERV-%'}
    E -- NO (Es SERVICIO: Flete, Garantía, Armado) --> F[EXCLUIR DEL RANKING<br>POL-CAT-01]
    E -- SÍ (Es PRODUCT) --> G[Agrupar por Master productId<br>POL-CAT-02]
    
    G --> H{¿Estado en Catálogo?}
    H -- Activo / Renombrado --> I[Usar commercial_name Actual<br>POL-CAT-03]
    H -- Eliminado Soft-Delete --> J[Usar Snapshot Histórico + Stock 0<br>POL-CAT-04]
    
    I --> K[Totalizar unitsSold y revenueGenerated]
    J --> K
    K --> L[Vincular currentStock de Variantes Vivas]
    L --> M[Ordenar: unitsSold DESC, revenue DESC]
    M --> N[Aplicar Tope Anti-DoS máx 50 registros]
    N --> O[Salida DTO: TopProductItemDto[]]
```

---

## 7. Matriz de Cumplimiento y Criterios de Aceptación para QA

| ID Prueba | Escenario de Validación | Resultado Esperado | Criterio de Éxito |
| :--- | :--- | :--- | :--- |
| **QA-TOP-01** | Venta combinada de una Laptop ($1,000) y Servicio de Garantía ($150). | El ranking lista la Laptop con 1 unidad y $1,000. El servicio de garantía **no figura** en la lista. | `items.some(i => i.productName.includes('Garantía')) === false`. |
| **QA-TOP-02** | Venta de 15 Camisetas Rojas M y 25 Camisetas Azules L del mismo `productId`. | Se presenta una sola entrada consolidada con **40 unidades vendidas**. | `items.find(i => i.productId === camisasId).unitsSold === 40`. |
| **QA-TOP-03** | Producto vendido bajo el nombre "Modelo A" y posteriormente renombrado a "Modelo B". | Se muestra como "Modelo B" acumulando todas las unidades vendidas antes y después del cambio. | `items.find(i => i.productId === prodId).productName === 'Modelo B'`. |
| **QA-TOP-04** | Producto estrella vendido en la primera quincena y eliminado lógicamente el día 20. | Al consultar el mes completo, el producto **sigue apareciendo** con sus unidades vendidas y `currentStock: 0`. | `items.find(i => i.productId === deletedId).unitsSold > 0` y `currentStock === 0`. |
| **QA-TOP-05** | Período sin ventas de mercancías (solo ventas de fletes/servicios o cero pedidos). | Retorna un arreglo vacío `[]` con código HTTP 200 sin lanzar excepciones. | `Array.isArray(response) && response.length === 0`. |
| **QA-TOP-06** | Parámetro `limit` enviado con valor mayor a 50 (ej. `limit=200`). | La consulta aplica el tope de seguridad (*Anti-DoS limit*) retornando máximo 50 registros. | `response.length <= 50`. |

---

## 8. Historial de Aprobaciones y Control de Versión

| Versión | Fecha | Autor / Rol | Modificaciones / Notas |
| :--- | :--- | :--- | :--- |
| **1.0.0** | 2026-10-15 | **Principal Product Catalog & Analytics Architect** | Emisión inicial oficial de las reglas de agregación de catálogo, exclusión estricta de servicios, consolidación de variantes, resiliencia ante renombres y gobernanza ante bajas lógicas (*Soft-Delete*). |
