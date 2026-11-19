# Inventory Thresholds and Stock Policy
**Enterprise Digital Transformation — Omnichannel Inventory Architecture & Domain Modeling**  
**Role:** Principal Inventory Architect & Backend Domain Modeler (E-commerce & POS)  
**Target Domain:** Inventory Auditing, Available Stock Calculation, US-53 Traffic Light Institutionalization & Soft-Delete Governance  
**Target Endpoints & Components:** `GET /api/v1/dashboard/inventory`, `GET /api/v1/inventory`, `InventoryDetail`, `Inventory`, `InventoryReservation`  
**Document Status:** OFFICIAL / RATIFIED ARCHITECTURAL SPECIFICATION  
**Version:** 1.0.0  
**Effective Date:** 2026-10-15  
**Canonical File Location:** `backend/documents/Inventory_Thresholds_and_Stock_Policy.md`  

---

## 1. Resumen Ejecutivo y Alcance del Documento

En un ecosistema comercial omnicanal donde conviven simultáneamente terminales presenciales de Punto de Venta (POS) y la plataforma de comercio electrónico (E-commerce), la confiabilidad de las cifras de existencias constituye el pilar operativo de la empresa.

Exponer datos inexactos de existencias acarrea dos patologías comerciales severas:
1. **Sobrevendeduría (*Overselling* / Quiebre Operativo):** Presentar como "disponible" mercancía que ya ha sido comprometida en carritos de compra activos, órdenes web en proceso de pago o apartados en tienda física. Esto genera órdenes no surtibles, contracargos, pérdida de confianza y fricciones con el consumidor final.
2. **Capital Inmovilizado No Visibilizado (*Dead Capital*):** La falta de un semáforo ejecutivo estandarizado impide que la gerencia y los compradores detecten a tiempo productos con rotación crítica que requieren reabastecimiento urgente (*Stock-out risk*) frente a artículos sobreabastecidos.

Este documento establece la auditoría estructural del modelo de datos de inventario, define matemáticamente la fórmula de **Stock Disponible** (`available = onHand - reserved`), institucionaliza los umbrales del **Semáforo de Inventario (US-53)**, concilia la variante de umbrales dinámicos del TDD y fija la gobernanza de inventario ante **Bajas Lógicas (*Soft-Delete*)**.

---

## 2. Auditoría Estructural de Entidades y Modelo de Dominio

La plataforma gestiona el inventario mediante un esquema desacoplado entre el inventario agregado maestro (`Inventory`), las variantes físicas específicas (`InventoryDetail`), las reservas transaccionales temporales (`InventoryReservation`) y el registro inmutable de auditoría tipo Kardex (`InventoryMovement`).

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                 ARQUITECTURA DE ENTIDADES DE INVENTARIO                     │
└─────────────────────────────────────────────────────────────────────────────┘

  [ CATÁLOGO MAESTRO DE INVENTARIO ]
  ┌─────────────────────────────────┐
  │ Inventory ('inventories')       │
  │ - id: UUID (PK)                 │
  │ - product_name: varchar(200)    │
  │ - brand, gender, status         │
  │ - stock: numeric(12,4)          │ ───► SUM(inventory_details.stock) [onHand]
  │ - reserved: numeric(12,4)       │ ───► SUM(inventory_reservations.quantity)
  │ - available: getter virtual     │ ───► stock - reserved
  │ - deleted_at: timestamptz       │
  └────────────────┬────────────────┘
                   │ 1
                   │
                   │ M
  [ VARIANTES FÍSICAS (SKU) ]
  ┌────────────────▼────────────────┐           [ RESERVAS EN CURSO ]
  │ InventoryDetail                 │           ┌─────────────────────────────────┐
  │ ('inventory_details')           │           │ InventoryReservation            │
  │ - id: UUID (PK)                 │           │ ('inventory_reservations')      │
  │ - sku: varchar(100) (UNIQUE)    │           │ - id: UUID (PK)                 │
  │ - size, color                   │           │ - order_id: UUID (FK)           │
  │ - stock: integer (onHand)       │           │ - product_id / inventory_id     │
  │ - unit_cost: numeric(10,2)      │           │ - quantity: integer             │
  │ - min_stock: integer            │           │ - status: ACTIVE | EXPIRED      │
  └────────────────┬────────────────┘           │ - expires_at: timestamptz       │
                   │                            └─────────────────────────────────┘
                   │ M
                   ▼
  [ MOVIMIENTOS KARDEX ]
  ┌───────────────────────────────────────────────────────────────────────────┐
  │ InventoryMovement ('inventory_movements')                                 │
  │ - id: UUID (PK)                                                           │
  │ - type: COMPRA | VENTA | AJUSTE_POSITIVO | AJUSTE_NEGATIVO | RESERVA      │
  │ - quantity, stock_before, stock_after: numeric(12,4)                      │
  │ - channel: TIENDA_FISICA | E_COMMERCE                                     │
  │ - reference_id (UUID compra/orden)                                        │
  └───────────────────────────────────────────────────────────────────────────┘
```

### 2.1 Inspección Detallada de Campos Existentes

| Entidad / Tabla | Campo Físico | Tipo de Dato | Rol Canónico en el Dominio | Observación Arquitectónica |
| :--- | :--- | :--- | :--- | :--- |
| `InventoryDetail` | `stock` | `integer` | **Stock Físico en Mano (`onHand`)** | Representa el conteo físico de unidades reales existentes en vitrina o almacén. Tiene restricción `CHECK (stock >= 0)`. |
| `InventoryDetail` | `unit_cost` | `numeric(10,2)` | **Costo Unitario de Adquisición** | Base para el cálculo de valuación financiera de inventario (`stock * unit_cost`). |
| `InventoryDetail` | `min_stock` | `integer` | **Punto de Reorden Operativo (SKU)** | Umbral operativo de compras definido a nivel de variante para emitir órdenes a proveedores. |
| `Inventory` | `stock` | `numeric(12,4)` | **Stock Físico Consolidado** | Totalizador agregado del producto maestro. Debe coincidir con `SUM(details.stock)`. |
| `Inventory` | `reserved` | `numeric(12,4)` | **Unidades Comprometidas (`reserved`)** | Cantidad total comprometida en carritos de compra o pedidos pendientes no surtidos. |
| `Inventory` | `available` | `getter (virtual)` | **Stock Comercial Disponible** | Método getter `Number(stock) - Number(reserved)`. No persistido en base de datos. |
| `InventoryReservation` | `quantity` | `integer` | **Volumen Reservado por Orden** | Unidades temporalmente bloqueadas para evitar colisiones entre el POS y la Web. |
| `InventoryReservation` | `status` | `enum` | **Estado de Reserva** | Estados: `ACTIVE` (bloquea stock), `CONFIRMED` (convertido en venta), `CANCELLED` / `EXPIRED` (libera stock). |

### 2.2 Auditoría de Territorialidad y Sucursales (`branchId`)

La inspección del esquema de datos identifica la siguiente realidad arquitectónica respecto a la territorialidad:
1. **Nivel Transaccional:** La tabla `order_deliveries` almacena `branch_id: UUID` vinculado a la entidad `Branch` (`branches`). Esto permite identificar territorialmente qué sucursal atiende el despacho o retiro en tienda (*Click & Collect*).
2. **Nivel Almacén:** Actualmente, la tabla `inventory_details` opera como catálogo centralizado de existencias corporativas. 
3. **Directriz de Aislamiento Territorial:** Para consultas analíticas (`/api/v1/dashboard/inventory`), cuando se provee el parámetro `branchId`, la consulta debe particionar el alcance sobre las existencias vinculadas a los movimientos u órdenes asignadas a dicha sucursal física, o mantener la valuación corporativa consolidada en sucursales maestras.

---

## 3. Definición Formal del Stock Disponible (Available Stock)

### 3.1 Fórmula Canónica de Disponibilidad Comercial

Queda terminantemente prohibido publicar o exponer como stock vendible el valor bruto de `stock` físico sin deducir los compromisos vigentes. La disponibilidad comercial se rige por la siguiente ecuación inmutable:

$$\text{available} = \max\left(0, \text{onHand} - \text{reserved}\right)$$

Donde:
* **$\text{onHand}$ (Stock Físico en Mano):** Cantidad total de existencias físicas reales alojadas en el almacén, bodega o góndola de tienda física (`InventoryDetail.stock` o `Inventory.stock`).
* **$\text{reserved}$ (Stock Comprometido / Reservado):** Sumatoria de todas las unidades asociadas a reservas activas no expiradas:
  $$\text{reserved} = \sum_{\substack{r \in \text{Reservations} \\ r.\text{status} = \text{'ACTIVE'} \\ r.\text{expires\_at} > \text{NOW()}}} r.\text{quantity}$$
* **$\max(0, \dots)$ (Blindaje contra Negatividad):** Bajo ninguna circunstancia el backend expondrá o serializará valores de disponibilidad negativos para clientes o canales de venta. Si por desfases operativos `reserved > onHand`, `available` retornará estrictamente `0` e invocará una alerta de discrepancia de Kardex.

### 3.2 Máquina de Estados Transaccional del Stock

```mermaid
stateDiagram-v2
    [*] --> onHand_Disponible: Ingreso por Compra / Recepción (Stock +N)
    
    onHand_Disponible --> Reservado_Activo: Checkout Web o Apartado POS (Reserved +K, Available -K)
    
    Reservado_Activo --> onHand_Disponible: Expiración de Reserva o Cancelación (Reserved -K, Available +K)
    
    Reservado_Activo --> Venta_Confirmada: Pago Exitoso / Despacho Aprobado
    Venta_Confirmada --> [*]: Rebaja Física de Kardex (onHand -K, Reserved -K)
    
    onHand_Disponible --> Ajuste_Inventario: Conteo Físico / Merma (onHand +/- M)
```

---

## 4. Consolidación de Umbrales de Semáforo: US-53 vs. TDD

Existe una dualidad entre la necesidad de supervisión ejecutiva visual (Dashboard) y el reabastecimiento granular de almacén (Kardex). Se define una arquitectura de **Doble Vía (*Dual-Track Governance*)** ratificada:

### 4.1 Vía Ejecutiva Oficial: Umbrales Absolutos de la US-53 (Obligatorio en Dashboard)

Para el widget analítico de inventario expuesto en `/api/v1/dashboard/inventory` y el consolidado `overview.inventory` (`InventorySectionDto`), se ratifican con carácter mandatorio e inmutable los umbrales fijos de la **Historia de Usuario US-53**:

| Semáforo | Código Semántico | Criterio de Unidades Disponibles | Significado Comercial y Operativo | Acción del Sistema |
| :---: | :---: | :---: | :--- | :--- |
| 🔴 | **CRITICAL / RED** | $\text{available} \le 10$ | **Existencias Críticas:** Riesgo inminente de quiebre de stock (*Stock-out*). Unidades insuficientes para abastecer la demanda diaria. | Dispara alerta visual prioritaria en el Dashboard; habilita notificación al comprador. |
| 🟡 | **WARNING / YELLOW** | $11 \le \text{available} \le 30$ | **Existencias en Alerta Preventiva:** Nivel de seguridad intermedio. Requiere planificar orden de compra a proveedor. | Señalización preventiva en amarillo; inclusión en reporte de reabastecimiento programado. |
| 🟢 | **HEALTHY / GREEN** | $\text{available} > 30$ | **Existencias Óptimas:** Nivel de cobertura saludable sin riesgo operativo. | Estado óptimo en verde; no requiere acción operativa inmediata. |

#### Formulación SQL Canónica para PostgreSQL (US-53):
```sql
SELECT
  COUNT(CASE WHEN id.stock > 30 THEN 1 END)::integer AS "greenStockCount",
  COUNT(CASE WHEN id.stock >= 11 AND id.stock <= 30 THEN 1 END)::integer AS "yellowStockCount",
  COUNT(CASE WHEN id.stock <= 10 THEN 1 END)::integer AS "redStockCount",
  COALESCE(SUM(id.stock * id.unit_cost), 0)::numeric(14,2) AS "totalValuation"
FROM inventory_details id
INNER JOIN inventories inv ON inv.id = id.inventory_id
WHERE inv.deleted_at IS NULL;
```

---

### 4.2 Vía Operativa: Umbrales Dinámicos por SKU (TDD / Procurement)

El documento TDD y el utilitario [`stock.helper.ts`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/inventory/helpers/stock.helper.ts) definen una regla dinámica proporcional al campo `min_stock` configurado por artículo:

* `StockStatus.BAJO`: $\text{stock} \le \text{minStock}$
* `StockStatus.MEDIO`: $\text{minStock} < \text{stock} \le (\text{minStock} \times 2)$
* `StockStatus.ALTO`: $\text{stock} > (\text{minStock} \times 2)$

#### Matriz de Conciliación y Firma de Aprobación Técnica

| Dimensión | Track 1: US-53 (Ratificado Oficial) | Track 2: TDD Dinámico (Variante Operativa) | Resolución Arquitectónica Vinculante |
| :--- | :--- | :--- | :--- |
| **Ámbito de Aplicación** | Dashboard Directivo y Métricas Generales (`/dashboard/inventory`). | Módulo Kardex, Gestión de Almacén y Compras (`/inventory`). | **No colisionan:** US-53 gobierna el Dashboard Macro; el TDD gobierna la reposición en compras. |
| **Métrica Base** | Conteo absoluto de unidades disponibles ($>30, 11-30, \le 10$). | Proporción relativa a `min_stock` configurado en cada variante. | Se mantiene US-53 en el Dashboard para estandarizar la supervisión visual ejecutiva. |
| **Gobernanza de Cambio** | **Línea base ratificada.** Requiere Change Request formal para modificarse. | Parámetro de inventario operativo vivo. | **Aprobado por el Principal Inventory Architect.** |

> [!IMPORTANT]
> **Protocolo de Aprobación Técnica:** Cualquier propuesta del equipo de desarrollo o producto para reemplazar los umbrales fijos de la US-53 en el Dashboard por umbrales dinámicos requerirá un *Architecture Decision Record (ADR)* aprobado unánimemente por el Tech Lead, el Product Owner y el CFO.

---

## 5. Gobernanza de Productos Eliminados (*Soft-Delete Policy*)

El sistema utiliza la columna `deleted_at: timestamptz` en las tablas `products` e `inventories`. Se establece una distinción tajante entre la **disponibilidad comercial para la venta** y la **auditoría contable de activos remanentes**:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│              POLÍTICA DE GOBERNANZA ANTE BAJAS LÓGICAS (SOFT-DELETE)        │
└─────────────────────────────────────────────────────────────────────────────┘

                  ¿El producto tiene 'deleted_at IS NOT NULL'?
                                     │
                    ┌────────────────┴────────────────┐
                    ▼                                 ▼
         [ ÁMBITO COMERCIAL ]              [ ÁMBITO CONTABLE / AUDITORÍA ]
   (Venta Web, POS y Top Products)          (Valuación de Activos en Bodega)
                    │                                 │
                    ▼                                 ▼
     available = 0 INMEDIATO           onHand FÍSICO SE PRESERVA EN AUDITORÍA
   * Excluido del catálogo activo.    * Las piezas en almacén siguen teniendo valor.
   * Prohibido agregar a carritos.    * Figuran en 'totalValuation' para cierre fiscal
   * En Top Products: currentStock=0.   hasta que se emita Acta de Merma/Destrucción.
```

### 5.1 Regla de Disponibilidad Comercial (Regla POL-INV-SD01)
* Si un producto o inventario es marcado como eliminado lógicamente (`deleted_at IS NOT NULL`):
  * **`available = 0` automático e inmediato.**
  * No podrá ser consultado ni ofertado a clientes en la tienda virtual ni en terminales POS.
  * En el ranking de productos más vendidos (`TopProductItemDto`), reportará de forma obligatoria `currentStock = 0`, protegiendo la coherencia comercial.

### 5.2 Regla de Auditoría de Activos Físicos Remanentes (Regla POL-INV-SD02)
* La baja lógica de una ficha de catálogo **no evapora físicamente las piezas de la bodega**.
* Las existencias remanentes físicas (`stock * unit_cost`) **deben permanecer auditables** en los reportes de cierre de balance y valuación total de inventario (`withDeleted()`) para cumplir con normativas fiscales y auditorías tributarias.
* Las unidades físicas solo se descargarán contablemente a cero mediante un movimiento de Kardex formal (`InventoryMovement`) con tipo `AJUSTE_NEGATIVO`, documentando la causa legal: *Baja por Obsolescencia, Merma Acreditada o Destrucción Notariada*.

---

## 6. Matriz de Criterios de Aceptación para QA Automation

| ID Prueba | Escenario de Validación | Entrada / Condición | Comportamiento Esperado | Criterio de Éxito |
| :--- | :--- | :--- | :--- | :--- |
| **QA-INV-01** | Cálculo de stock disponible con reservas activas. | `onHand = 50`, `reserved = 15`. | `available` debe reportar exactamente `35`. | `available === 35`. |
| **QA-INV-02** | Blindaje contra stock disponible negativo. | `onHand = 10`, `reserved = 15`. | `available` debe truncar a `0`, nunca números negativos. | `available === 0`. |
| **QA-INV-03** | Umbral US-53 Crítico (Rojo). | `available = 10` (o menor). | Clasificado en `redStockCount` (<= 10). | `result.redStockCount === 1`. |
| **QA-INV-04** | Umbral US-53 Alerta (Amarillo). | `available = 11` y `available = 30`. | Ambos casos caen en `yellowStockCount`. | `result.yellowStockCount === 2`. |
| **QA-INV-05** | Umbral US-53 Óptimo (Verde). | `available = 31` (o mayor). | Clasificado en `greenStockCount` (> 30). | `result.greenStockCount === 1`. |
| **QA-INV-06** | Exclusión comercial de producto soft-deleted. | Producto con `deleted_at != null` y 50 unidades en bodega. | En catálogo y Top Products reporta `currentStock = 0`. | `dto.currentStock === 0`. |
| **QA-INV-07** | Preservación contable de activo soft-deleted. | Producto soft-deleted con 50 u. a costo $10.00. | Su valuación ($500.00) se incluye en auditoría de balance. | `auditValuation >= 500`. |

---

## 7. Control de Versiones y Aprobaciones Técnicas

| Versión | Fecha | Autor / Rol | Modificaciones / Estado |
| :--- | :--- | :--- | :--- |
| **1.0.0** | 2026-10-15 | **Principal Inventory Architect & Backend Domain Modeler** | Emisión inicial oficial. Institucionalización de la fórmula `available = onHand - reserved`, ratificación obligatoria de los umbrales US-53 para Dashboard, conciliación del TDD y gobernanza de bajas lógicas. |
