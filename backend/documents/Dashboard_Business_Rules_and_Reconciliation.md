# REGLAS DE NEGOCIO Y CONCILIACIÓN DE REQUISITOS DEL DASHBOARD
## Conciliación Oficial: Historias de Usuario (US-51, US-52, US-53) vs. Documento TDD

**Rol:** Lead Product Architect & Business Analyst especialista en POS, E-Commerce y Métricas Financieras  
**Proyecto:** Enterprise Digital Transform — Backend Core  
**Fecha de Emisión:** 12 de Octubre de 2026  
**Documento Oficial:** `backend/documents/Dashboard_Business_Rules_and_Reconciliation.md`  

---

## 1. Matriz de Conciliación de Requisitos (US-51 / US-52 / US-53 vs. TDD)

La siguiente matriz documenta cada punto de fricción o discrepancia entre las Historias de Usuario funcionales y el diseño técnico original (TDD), estableciendo la resolución arquitectónica vinculante:

| Requisito / Tema | Especificación Historia de Usuario | Especificación Documento TDD | Dictamen y Conciliación Oficial del Arquitecto | Justificación Técnica y de Negocio |
| :--- | :--- | :--- | :--- | :--- |
| **Tarjetas Principales (KPI Cards) [US-51]** | Define 3 tarjetas obligatorias: Ingresos Totales, Cantidad de Ventas y Ticket Promedio. | Proponía incluir Margen Bruto / Utilidad Bruta como tarjeta principal en la cabecera. | **Se aprueban las 3 tarjetas de la US-51 como Core Obligatorio.**<br>El Margen Bruto queda como métrica secundaria/condicional. | La auditoría de base de datos confirmó que `order_items` no tiene `unit_cost_snapshot`. No se puede forzar un KPI como tarjeta principal obligatoria si los datos fuente históricos no existen. |
| **Ticket Promedio con Cero Ventas [US-51]** | No especifica formalmente el caso de borde $0 / 0$. | Sugería devolver `0.00` en caso de división por cero. | **Se aprueba retornar `null` con metadato explicativo `reason: "NO_SALES_IN_PERIOD"`.** | Retornar `$0.00` comunica falsamente que se concretaron ventas con precio cero. `null` refleja con exactitud la inexistencia de transacciones en el periodo. |
| **Granularidad en Gráficos Mensuales [US-52]** | Propone agrupar la serie temporal del mes por **SEMANA (`WEEK`)**. | Propone agrupar la serie temporal mensual por **DÍA (`DAY`)**. | **Se establece Contrato de Granularidad Dinámica.**<br>• Por defecto en vista mensual ejecutiva: `WEEK` (US-52).<br>• Soporte de parámetro opcional `granularity=DAY` para auditoría operativa (TDD). | Permite al dashboard administrativo renderizar una gráfica limpia de 4 barras/puntos semanales (US-52), pero habilita al analista expandir la vista a 30 días para detectar picos específicos. |
| **Definición de Fidelización de Clientes [US-52]** | Clasifica según el **histórico global de vida útil**: Compra Única = 1 orden en total; Recurrente = 2+ órdenes en total. | Clasifica según el **periodo evaluado**: Clientes con órdenes previas al rango de fechas vs clientes de primera compra en el rango. | **Se adopta US-52 como modelo estándar para el widget.**<br>Se añade desglose de cohortes relativas en metadatos para análisis avanzado. | La métrica global de la US-52 es intuitiva para el equipo comercial y no distorsiona la lealtad del comprador al cambiar la ventana de fechas del filtro. |
| **Umbrales de Alertas de Stock [US-53]** | Umbrales absolutos fijos:<br>🟢 Verde: $> 30$ u.<br>🟡 Amarillo: $11 - 30$ u.<br>🔴 Rojo: $\le 10$ u. | Umbral dinámico relativo:<br>Alerta si `stock <= min_stock` configurado por SKU en `inventory_details`. | **Se adopta estrictamente la regla fija de US-53 (Verde >30, Amarillo 11-30, Rojo <=10).**<br>El `min_stock` se mantiene solo como flag secundario `isBelowMinStock: boolean`. | Cumple la directriz de respetar las Historias de Usuario acordadas con el cliente. La regla tripartita fija estandariza los tableros de supervisión visual inmediata. |
| **Taxonomía de Canales de Venta** | Asume existencia de ventas físicas (POS) y ventas web (Online). | No define clasificación ante registros sin trazabilidad. | **Se establece taxonomía estricta de 3 estados:**<br>`POS`, `ONLINE` y `UNKNOWN`. | **Prohibido redistribuir o maquillar registros como `ONLINE` si no tienen origen certificado.** Preserva la veracidad contable de los datos. |

---

## 2. Fórmulas Contables Oficiales

### 2.1 Fórmula Oficial: Ticket Promedio (Average Order Value - AOV)

$$\text{Ticket Promedio} = \frac{\text{Ingresos Contabilizables del Período}}{\text{Cantidad de Ventas Concretadas del Período}}$$

#### Especificación de Reglas de Cálculo:
1. **Numerador — Ingresos Contabilizables del Período:**
   - Sumatoria de `orders.total_amount` donde:
     - `orders.status NOT IN ('CANCELLED')`
     - `payments.status = 'APPROVED'` (o pedidos confirmados válidos según política de pago).
   - *Nota de delivery:* El costo de envío (`delivery_cost`) forma parte del total recaudado en la transacción comercial y se computa dentro del ticket pagado por el cliente, salvo que se solicite filtro explícito de "Ticket Promedio de Mercancía" (`subtotal - discount_total`).
2. **Denominador — Cantidad de Ventas Concretadas del Período:**
   - Conteo único de `orders.id` que cumplan las condiciones del numerador en el rango temporal.
3. **Tratamiento del Caso Cero (División por Cero):**
   - Cuando $\text{Cantidad de Ventas} = 0$:
   - **Contrato JSON Oficial:**
     ```json
     {
       "averageTicket": null,
       "totalRevenue": 0.00,
       "totalSalesCount": 0,
       "metricStatus": {
         "code": "NO_SALES_IN_PERIOD",
         "message": "No se registraron ventas contabilizables en el rango de fechas seleccionado."
       }
     }
     ```

---

### 2.2 Fórmulas de Ingresos (Bruto, Descuentos y Neto)

1. **Ingresos Brutos de Catálogo (Gross Revenue):**
   $$\text{Ingresos Brutos} = \sum (\text{order\_items.sale\_price\_snapshot} \times \text{order\_items.quantity})$$
2. **Total de Descuentos Otorgados (Discounts Total):**
   $$\text{Total Descuentos} = \sum \text{orders.discount\_total}$$
3. **Ingresos Netos Operativos (Net Merchandise Sales):**
   $$\text{Ingresos Netos} = \text{Ingresos Brutos} - \text{Total Descuentos}$$
4. **Ingreso Total Transaccional (Total Billed / Cash Inflow):**
   $$\text{Ingreso Total} = \text{Ingresos Netos} + \sum \text{orders.delivery\_cost}$$
   *(Equivale a $\sum \text{orders.total\_amount}$ de las órdenes elegibles).*

---

### 2.3 Fórmulas de Fidelización y Lealtad de Clientes

Para el widget analítico de clientes se aprueba la siguiente lógica de segmentación:

1. **Segmento Clientes de Compra Única (One-Time Buyers):**
   $$\text{Clientes Compra Única} = \{ c \in \text{Customers} \mid c.\text{total\_orders} = 1 \}$$
2. **Segmento Clientes Recurrentes (Returning / Loyal Customers):**
   $$\text{Clientes Recurrentes} = \{ c \in \text{Customers} \mid c.\text{total\_orders} \ge 2 \}$$
3. **Tasa de Fidelización / Retención (Repeat Customer Rate):**
   $$\text{Tasa de Retención (\%)} = \frac{\text{Conteo Clientes Recurrentes}}{\text{Conteo Total de Clientes con al menos 1 orden}} \times 100$$
   *(Si el conteo total es 0, retorna `null` con razón `NO_CUSTOMERS_WITH_ORDERS`).*

---

## 3. Matriz de Reglas de Negocio para el Dashboard

```
                                 POLÍTICAS DE NEGOCIO
  ┌─────────────────────────────────────────────────────────────────────────────────┐
  │ 1. CANALES:   POS (Físico) │ ONLINE (Web) │ UNKNOWN (Sin asignar)               │
  │    * Prohibida la suposición o forzado de canales sin trazabilidad.             │
  ├─────────────────────────────────────────────────────────────────────────────────┤
  │ 2. CLIENTES:  Registrados (Customer UUID) + Invitados (Guest Hash)              │
  │    * Ambos computan ingresos; el conteo de clientes únicos los separa.          │
  ├─────────────────────────────────────────────────────────────────────────────────┤
  │ 3. SOFT DELETE: deleted_at en Producto/Cliente NO afecta ventas históricas.     │
  │    * La venta cerrada es inmutable por principio contable.                      │
  ├─────────────────────────────────────────────────────────────────────────────────┤
  │ 4. SERVICIOS: Se integran en Ingresos Totales pero se EXCLUYEN de inventarios.  │
  ├─────────────────────────────────────────────────────────────────────────────────┤
  │ 5. COSTOS FALTANTES: Si falta unit_cost_snapshot en el ítem -> grossProfit=null. │
  │    * Prohibido asumir costo cero ($0.00).                                       │
  └─────────────────────────────────────────────────────────────────────────────────┘
```

### 3.1 Canales de Venta (Taxonomía y Restricción Antimanipulación)

* **Valores Oficiales del Enum de Canal:**
  - `POS`: Venta efectuada en caja presencial / terminal punto de venta.
  - `ONLINE`: Venta generada a través de la tienda virtual (web / móvil).
  - `UNKNOWN`: Venta histórica o registro sin etiqueta comprobable de origen.
* **Regla Antimanipulación (Integérrima):**
  - Si un registro histórico en la base de datos no tiene origen explícito o fue generado antes de la columna de canal, el backend **debe categorizarlo obligatoriamente como `UNKNOWN`**.
  - Queda terminantemente prohibido ejecutar agregaciones que reasignen registros no clasificados a `ONLINE` o `POS` de forma arbitraria. Los dashboards deben mostrar la barra o leyenda `Sin Clasificar (UNKNOWN)` si existen registros huérfanos.

---

### 3.2 Clientes Invitados vs. Clientes Registrados

* **Clientes Registrados (`Customer`):**
  - Tienen cuenta activa, clave hasheada y UUID en `orders.customer_id`.
  - Tienen historial de compras persistente que alimenta `customer.total_orders` y `customer.total_spent`.
* **Clientes Invitados (`GuestCustomer`):**
  - Compran sin registro mediante checkout exprés (`orders.guest_customer_id`).
  - Están vinculados al hash de seguridad `guest_order_access_token_hash`.
* **Tratamiento en el Dashboard:**
  - **Ingresos y Ventas:** Se integran al 100% en los KPIs monetarios (`totalRevenue`, `salesCount`, `averageTicket`).
  - **Conteo de Clientes Únicos:** Los registrados se agrupan por `customer_id`. Los invitados se tratan como compradores individuales independientes usando la identidad de contacto `COALESCE(customer_email, guest_customer_id)`.
  - **Fidelización:** Los clientes invitados se contabilizan en el segmento `One-Time Buyers` salvo que se realice una consolidación retrospectiva por correo electrónico verificada.

---

### 3.3 Tratamiento de Registros con Borrado Lógico (Soft Delete: `deleted_at`)

* **Inmutabilidad de Ventas Pasadas:**
  - Las entidades [`Product`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/products/entities/product.entity.ts) y [`Customer`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/customers/entities/customer.entity.ts) poseen columna `deleted_at timestamptz`.
  - Si un administrador elimina lógicamente un producto o se desactiva un cliente, **las órdenes y los items vendidos en el pasado NO se modifican, NO se filtran y NO se descuentan del Dashboard**.
  - Las consultas analíticas deben incluir expresamente las ventas de productos archivados utilizando `withDeleted()` en TypeORM:
    ```typescript
    // En consultas de métricas de ventas
    orderItemRepository.createQueryBuilder('item')
      .leftJoinAndSelect('item.product', 'product')
      // Se audita la venta histórica sin importar si product.deletedAt IS NOT NULL
    ```
  - Los reportes de catálogo e inventario actual sí omiten los ítems borrados lógicamente.

---

### 3.4 Ítems Tipo 'Servicio'

* **Estado Actual del Modelo:**
  - Actualmente el catálogo es 100% de mercancía física. No existe discriminador `is_service` en `products`.
* **Regla Preventiva de Arquitectura:**
  - Si se introducen conceptos intangibles (cargos de instalación, fletes, servicios técnicos o garantías):
    1. **En Módulos Financieros:** Se suman al ingreso bruto y neto de ventas.
    2. **En Módulos de Inventario:** Se excluyen de las tablas de existencias, cálculo de valoración de stock y de las alertas de inventario bajo (US-53).

---

### 3.5 Comportamiento ante Costos Históricos Faltantes (Margen Bruto)

Dado que [`order_items`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/orders/entities/order-item.entity.ts) cuenta con `salePriceSnapshot` pero carece de `unit_cost_snapshot`:

* **Regla Contable Estricta:**
  - **Prohibido asumir Costo = 0:** Asumir que el costo fue `$0.00` produciría un margen falso del 100%, constituyendo una falta grave de auditoría financiera.
* **Comportamiento Oficial de la API:**
  - En la respuesta del endpoint analítico:
    ```json
    {
      "grossProfit": null,
      "grossMarginPercentage": null,
      "costStatus": {
        "isAvailable": false,
        "reason": "HISTORICAL_COST_SNAPSHOT_UNAVAILABLE",
        "message": "El modelo actual de datos no congela el costo unitario de compra al momento de la venta. Se requiere la migración D-02 para activar este indicador."
      }
    }
    ```
  - Si el negocio solicita expresamente un valor aproximado, este debe etiquetarse en un campo aparte como `estimatedGrossProfitUsingCurrentCost` advirtiendo que utiliza el `unit_cost` actual de `inventory_details`.

---

## 4. Contrato de Respuesta Unificado para el Endpoint del Dashboard

Para asegurar que el frontend (`erp-admin`) y los consumidores de la API reciban un contrato predecible y tipado, se define la siguiente interfaz de transporte:

```typescript
export interface DashboardSummaryResponse {
  period: {
    startDate: string; // ISO 8601 UTC
    endDate: string;   // ISO 8601 UTC
    timezone: string;  // e.g. "America/El_Salvador"
  };
  cards: {
    totalRevenue: number;         // US-51 (Obligatorio)
    totalSalesCount: number;      // US-51 (Obligatorio)
    averageTicket: number | null; // US-51 (null si totalSalesCount == 0)
    averageTicketReason?: string;
    grossProfit: number | null;   // Condicionado a D-02
  };
  timeSeries: {
    granularity: 'DAY' | 'WEEK' | 'MONTH';
    dataPoints: Array<{
      label: string;
      date: string;
      revenue: number;
      salesCount: number;
    }>;
  };
  customerLoyalty: {
    oneTimeBuyers: number;        // US-52 (total_orders == 1)
    recurrentBuyers: number;      // US-52 (total_orders >= 2)
    repeatCustomerRate: number | null;
  };
  inventoryAlerts: {
    greenStockCount: number;      // US-53 (> 30 unidades)
    yellowStockCount: number;     // US-53 (11 - 30 unidades)
    redStockCount: number;        // US-53 (<= 10 unidades)
  };
  channelBreakdown: {
    onlineRevenue: number;
    posRevenue: number;
    unknownRevenue: number;       // Cumple norma antimanipulación
  };
}
```

---

## 5. Dictamen Final de Conciliación

> **RESOLUCIÓN FORMAL:**  
> Las discrepancias identificadas entre las Historias de Usuario (US-51, US-52, US-53) y el documento TDD quedan formalmente **CONCILIADAS Y RESUELTAS**.  
> El equipo de ingeniería debe implementar los endpoints analíticos sujetándose estrictamente a las fórmulas, taxonomías y contratos estipulados en este documento.
