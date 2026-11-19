# Especificación Técnica: Tarjetas Principales del Dashboard y Delimitación de Alcance del Margen Bruto Analítico

**Código de Documento:** SPEC-FIN-DASH-US51-V1  
**Estándar Regulatorio:** NIIF 15 / IFRS 15, US-51 Dashboard KPI Architecture  
**Responsables:** Senior QA Automation Engineer & Technical Writer, Principal Financial Systems Architect  
**Estado:** Aprobado / Firmado  

---

## 1. Declaración Formal de Alcance (US-51 vs Margen Bruto Analítico)

> [!IMPORTANT]
> **REGLA DE ORO DE ALCANCE (US-51):**  
> El **Margen Bruto Analítico (`grossMargin`)** es un indicador financiero **opcional y condicional**, estrictamente sujeto a la calidad e integridad de los snapshots de costos históricos. **BAJO NINGUNA CIRCUNSTANCIA REEMPLAZA NI SUBORDINA** a las tres tarjetas principales obligatorias exigidas por la historia de usuario **US-51**:
> 1. **Ingresos Totales (`totalRevenue` / `collectedGross`)**
> 2. **Cantidad de Ventas (`salesCount`)**
> 3. **Ticket Promedio (`ticketAverage`)**

Si el Margen Bruto Analítico se encuentra bloqueado o congelado (`isAvailable: false` / `grossMargin.value: null`) debido a datos incompletos, el Dashboard **debe continuar operando y renderizando con total normalidad y alta fidelidad sus 3 tarjetas principales**.

---

## 2. Tarjetas Principales Obligatorias del Dashboard (US-51)

Las tres tarjetas principales conforman el núcleo financiero operativo del sistema y deben cumplir con las siguientes reglas contables y de agregación:

```mermaid
flowchart TD
    A[Transacciones Aprobadas en Ventana Temporal] --> B[Agregación Anti-Cartesiana]
    B --> C[Tarjeta 1: totalRevenue]
    B --> D[Tarjeta 2: salesCount]
    C --> E[Tarjeta 3: ticketAverage]
    D --> E
    E --> F{salesCount == 0?}
    F -- Sí --> G[currentValue: null<br>reason: NO_COMPLETED_SALES]
    F -- No --> H[currentValue: totalRevenue / salesCount<br>ROUND_HALF_UP 2 dec]
```

### 2.1 Tarjeta 1: Ingresos Totales (`totalRevenue`)
- **Fórmula Contable Oficial:**
  $$\text{totalRevenue} = \text{collectedGross} - \text{discounts} - \text{effectiveRefunds}$$
- **Criterio de Elegibilidad Temporal:** Basado exclusivamente en la fecha contable aprobada de recepción de fondos (`p.approved_at` / fecha de captura efectiva) dentro del intervalo semi-abierto UTC $[startUtc, endUtcExclusive)$.
- **Exclusión de Intenciones:** Excluye de forma absoluta carritos abandonados, pedidos cancelados (`CANCELLED`), y transacciones con estado `PENDING`, `FAILED` o `REJECTED`.

### 2.2 Tarjeta 2: Cantidad de Ventas (`salesCount`)
- **Definición de Conteo Único:** Representa el número de órdenes comerciales únicas que acreditaron al menos una captura exitosa en el período.
- **Prevención de Doble Conteo por Pagos Divididos (Split Payments):** Se calcula estrictamente como:
  $$\text{salesCount} = \text{COUNT(DISTINCT transaction\_id)}$$
- **Protección Cartesiana:** Preagregación previa en CTEs PostgreSQL antes de uniones con líneas de pedido o ítems (`OrderItem`), erradicando la multiplicación artificial de registros.

### 2.3 Tarjeta 3: Ticket Promedio (`ticketAverage`)
- **Fórmula Aprobada:**
  $$\text{ticketAverage} = \frac{\text{totalRevenue}}{\text{salesCount}}$$
- **Manejo Estricto de Denominador Cero:**
  - Si $\text{salesCount} = 0$: El servicio **no intenta dividir**, ni retorna `NaN`, `Infinity` ni `0.00`.
  - Retorna de forma segura y tipada:
    - `currentValue: null`
    - `isAvailable: false`
    - `reason: 'NO_COMPLETED_SALES'`
    - `formattedChange: 'N_A'`
    - `trend: 'DOWN'` (si hubo ventas en el período anterior) o `'N_A'` (si no hubo ventas previas).
- **Precisión:** Calculado con `Decimal.js` a 28 dígitos significativos y redondeo `ROUND_HALF_UP` serializado en cadena de texto a 2 decimales (ej. `"333.33"`).

---

## 3. Indicador Analítico Condicional: Margen Bruto (`grossMargin`)

El Margen Bruto Analítico proporciona visibilidad sobre la rentabilidad neta de la mercancía, condicionado a la existencia de auditoría de costos históricos verificables.

### 3.1 Fórmula Oficial del Margen Bruto
$$\text{grossProfit} = \text{Net Revenue without Tax} - \text{Historical COGS}$$
$$\text{grossMargin (\%)} = \left(\frac{\text{grossProfit}}{\text{Net Revenue without Tax}}\right) \times 100$$

### 3.2 Regla de Oro Contable (Prohibición de Precios de Catálogo)
Está **estrictamente prohibido** utilizar precios actuales de catálogo (`Product.price`) o costos vigentes de almacén (`Inventory.cost`) para valorar ventas pasadas:
- Un incremento o ajuste de costo de proveedor meses después de una venta histórica no debe alterar el margen de ejercicios contables cerrados.
- Todo cálculo debe nutrirse de snapshots inmutables (`unitCostSnapshot` y `salePriceSnapshot`) grabados al momento de emitirse la venta.

### 3.3 Tratamiento de Servicios POS
- Los conceptos intangibles (flete, armado de muebles, instalación POS) no son inventario físico de almacén.
- **Condición de Exención:** Solo se permite asumir costo directo de cero (\$0.00) si existe una **política contable aprobada registrada formalmente** en la base de datos (`CostAccountingPolicy` con `allowZeroCostServices: true` y `approvedPolicyReference`).
- En ausencia de política formal registrada, las líneas de servicio sin snapshot se computan como costos faltantes e invalidan el cálculo del margen.

### 3.4 Política ante Datos Incompletos y Ratio de Cobertura (`coverageRatio`)
Si al menos una línea física o servicio sin política carece de `unitCostSnapshot`:
- `isAvailable = false`
- `grossMargin.value = null`
- `grossMarginPercentage = null`
- `reason = 'HISTORICAL_COST_UNAVAILABLE'`
- `coverageRatio = 'xx.xx%'`: Métrica que informa a la gerencia qué porcentaje de las líneas de venta sí cuentan con respaldo fidedigno de costo.

### 3.5 Ajuste de Devoluciones y Protección de Ingreso Cero/Negativo
- **Devoluciones Físicas:** El COGS devuelto $\sum (\text{returnedQuantity} \times \text{unitCostSnapshot})$ se deduce del COGS total, y el valor neto facturado se disminuye en concordancia.
- **Devoluciones Monetarias Parciales:** Deducción proporcional: $\text{COGS} \times \left(1 - \frac{\text{Refund}}{\text{Net Revenue}}\right)$.
- **Ingreso Neto Cero ($\text{Net Revenue} = 0$):** Retorna `grossMargin.value = null` con `reason: 'ZERO_NET_REVENUE'`.
- **Ingreso Neto Negativo ($\text{Net Revenue} < 0$):** Retorna `grossMargin.value = null` con `reason: 'NEGATIVE_NET_REVENUE'`.

---

## 4. Matriz Comparativa de Comportamiento de Tarjetas

| Tarjeta / Métrica | Obligatoria en US-51 | Manejo ante Escenario Límite | Valor si no hay datos / Ventas = 0 | Razón Semántica Emitida |
| :--- | :--- | :--- | :--- | :--- |
| **Ingresos Totales (`totalRevenue`)** | Sí | Acumula solo capturas aprobadas en la ventana UTC. | `"0.00"` | `null` |
| **Ventas Únicas (`salesCount`)** | Sí | Conteo de transacciones únicas (`COUNT DISTINCT`). | `0` | `null` |
| **Ticket Promedio (`ticketAverage`)** | Sí | Denominador cero interceptado antes de dividir. | `null` | `'NO_COMPLETED_SALES'` |
| **Margen Bruto (`grossMargin`)** | **No (Opcional / Analítica)** | Congelado preventivamente si faltan snapshots o $\text{NetRev} \le 0$. | `null` | `'HISTORICAL_COST_UNAVAILABLE'` / `'ZERO_NET_REVENUE'` |

---

## 5. Resumen de Pruebas Unitarias Automatizadas (Jest)

La suite de validación [summary-cards-and-margin.spec.spec.ts](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/dashboard/summary-cards-and-margin.spec.spec.ts) audita el 100% de los casos límite:
1. **Ticket Promedio con `salesCount = 0`**: Verifica `currentValue: null` y `reason: 'NO_COMPLETED_SALES'`.
2. **Snapshot Inmutable vs Catálogo Actual**: Demuestra que los cambios posteriores en catálogo no alteran el margen de ventas históricas.
3. **Cobertura Parcial de Costos**: Valida `coverageRatio` y `reason: 'HISTORICAL_COST_UNAVAILABLE'`.
4. **Devoluciones Parciales y Totales**: Deducen proporcionalmente ingresos y COGS.
5. **Precisión Numérica**: Previene desviaciones de punto flotante binario IEEE 754 mediante serialización en cadenas de texto estándar JSON.
