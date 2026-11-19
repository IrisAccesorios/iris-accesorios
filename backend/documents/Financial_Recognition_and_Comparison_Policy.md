# MANUAL TÉCNICO DE RECONOCIMIENTO DE INGRESOS Y COMPARACIÓN HISTÓRICA
## Arquitectura de Sistemas Financieros, Políticas Contables y Algoritmos de Analítica Temporal

**Rol:** Principal Financial Systems Architect & DBA Experto en Auditoría Contable de Software  
**Proyecto:** Enterprise Digital Transform — Backend Core  
**Fecha de Emisión:** 12 de Octubre de 2026  
**Documento Oficial:** `backend/documents/Financial_Recognition_and_Comparison_Policy.md`  

---

## 1. Manual de Reconocimiento de Ingresos y Tratamiento Contable

Este capítulo define las políticas contables que rigen la imputación de ingresos en el motor de analítica, garantizando el cumplimiento de las normas internacionales de contabilidad (NIIF 15 / IFRS 15: *Ingresos de Actividades Ordinarias procedentes de Contratos con Clientes*) adaptadas a la arquitectura transaccional de la base de datos PostgreSQL.

### 1.1 Criterio de "Ingreso Relevante" (Revenue Recognition Gate)

No todo pedido registrado en el sistema constituye un ingreso financiero real. El sistema clasifica las intenciones de compra versus los ingresos realizados bajo la siguiente política:

```
  [Carrito / Cart]
         │ (Intención preliminar: NO es ingreso contable)
         ▼
  [Checkout / Order NEW]
         │ (Compromiso transaccional con reserva de stock: NO devengado)
         ▼
  [Captura de Pago / Payment APPROVED] ────► ¡RECONOCIMIENTO DE INGRESO DEVENGADO!
         │                                   (Evento financiero vinculante)
         ▼
  [Entrega / Order DELIVERED] ─────────────► ¡INGRESO REALIZADO Y CONSOLIDADO!
```

#### Regla de Elegibilidad Contable
Una orden se califica como **Ingreso Relevante** si y solo si cumple concurrentemente:
1. **Estado de Pago:** `payments.status = 'APPROVED'` (o captura exitosa confirmada por pasarela).
2. **Estado de Orden:** `orders.status NOT IN ('CANCELLED')`.
3. **Exclusiones Explícitas:**
   - Carritos abandonados o activos (`carts`).
   - Órdenes en estado `NEW` con pago `PENDING` cuyo plazo (`payment_deadline`) esté expirado o pendiente de acreditación bancaria.
   - Transacciones con pago `FAILED` o `CANCELLED`.

---

### 1.2 Tratamiento de Descuentos e Impuestos (IVA 13% El Salvador)

#### A. Tratamiento de Descuentos (Discounts Policy)
1. **Descuentos a Nivel de Ítem:**
   - Registrados en `order_items.discount_snapshot` (`%` o monto).
   - El precio unitario de facturación es `order_items.unitPrice` (precio neto tras promoción).
2. **Descuentos Globales a Nivel de Orden:**
   - Registrados en `orders.discount_total`.
   - **Regla Contable:** Los descuentos **NO constituyen un ingreso**. Se deducen inmediatamente del ingreso bruto de mercancía para determinar el ingreso neto:
     $$\text{Ingreso Neto de Mercancía} = \sum (\text{order\_items.sale\_price\_snapshot} \times \text{quantity}) - \text{orders.discount\_total}$$

#### B. Tratamiento Tributario del Impuesto al Valor Agregado (IVA)
En El Salvador, la tasa general del IVA es del **13%** (Regulado por la Ley de Impuesto a la Transferencia de Bienes Muebles y a la Prestación de Servicios).

| Tipo de Reporte | Tratamiento del IVA | Fórmula Aplicable | Audiencia / Uso |
| :--- | :--- | :--- | :--- |
| **Ingreso Transaccional Bruto (Cash Inflow)** | **IVA Incluido** | $\text{Total Facturado} = \text{orders.total\_amount}$ | Flujo de Caja, Conciliación Bancaria, Pasarelas de Pago. |
| **Ingreso Contable Operativo (Net Revenue)** | **IVA Excluido** | $\text{Venta Neta} = \frac{\text{orders.total\_amount} - \text{orders.delivery\_cost}}{1.13}$ | Estado de Resultados (P&L), Rentabilidad y Margen Real. |
| **Débito Fiscal IVA Recaudado** | **13% del Valor Neto** | $\text{IVA Recaudado} = \text{Venta Neta} \times 0.13$ | Declaración Tributaria (F-07 Ministerio de Hacienda). |

> **DIRECTRIZ PARA EL DASHBOARD:**  
> La tarjeta principal **"Ingresos Totales"** reporta el valor transaccional bruto efectivamente cobrado (`orders.total_amount`), mientras que los reportes de contabilidad avanzada desglosan el ingreso neto operativo y el débito fiscal en metadatos para evitar contingencias fiscales.

---

### 1.3 Tratamiento Contable de Reversos, Reembolsos (*Refunds*) y Devoluciones

#### El Principio de No Alteración Histórica (*Accrual & Immutability Principle*)
En contabilidad profesional y auditoría fiscal, **queda prohibido retroceder en el tiempo para restar ingresos de un mes contable cerrado**.

* **Escenario de Conflicto:**  
  Un pedido fue pagado el **28 de Septiembre** por $100.00. El cliente solicita una devolución y el reembolso es aprobado el **5 de Octubre**.
* **Tratamiento Erróneo (Desaconsejado):**  
  Modificar retrospectivamente el reporte de Septiembre dejándolo en $0.00. Esto destruye la conciliación bancaria y la declaración de IVA ya presentada en Septiembre.
* **Tratamiento Oficial Aprobado (*Contra-Revenue Accounting*):**  
  1. El ingreso de Septiembre permanece intacto ($100.00) en la fecha `approved_at = '2026-09-28'`.
  2. El reembolso se reconoce contablemente como una deducción (**Cuenta Contra-Ingreso / Devoluciones sobre Ventas**) en la fecha en que se ejecuta el reverso: `refunded_at = '2026-10-05'`.
  3. En las series temporales:
     - El gráfico de Septiembre muestra la venta en su día.
     - El gráfico de Octubre refleja la deducción en el día en que ocurrió el reverso.

```
Septiembre 2026 (Mes de Venta)    Octubre 2026 (Mes de Reembolso)
┌──────────────────────────────┐   ┌──────────────────────────────┐
│ Ingresos Brutos:     $100.00 │   │ Ingresos Brutos:     $500.00 │
│ Devoluciones:          $0.00 │   │ Devoluciones (Deducción):-$100│
│ Ingreso Reconocido:  $100.00 │   │ Ingreso Reconocido:  $400.00 │
└──────────────────────────────┘   └──────────────────────────────┘
```

---

## 2. Especificación Algorítmica de Comparación Histórica (*Period-over-Period*)

Para que las métricas de comparación porcentual (`changePercentage`) y valores anteriores (`previousValue`) sean veraces, el sistema implementa dos modalidades de cálculo temporal:

---

### 2.1 Modalidad A: Período Calendario Inmediato Anterior (Full Period vs. Full Prior Period)

Utilizado cuando el período evaluado es un ciclo temporal ya concluido (ej. Mes cerrado anterior vs dos meses atrás, Semana cerrada anterior vs semana previa).

#### Lógica de Desplazamiento de Fechas (*Offset Engine*):
* Si el período seleccionado es un mes calendario completo:
  - $\text{Fecha Inicio Actual} = 2026-09-01T00:00:00Z$
  - $\text{Fecha Fin Actual} = 2026-09-30T23:59:59Z$
  - $\text{Fecha Inicio Anterior} = \text{Fecha Inicio Actual} - 1 \text{ Mes} = 2026-08-01T00:00:00Z$
  - $\text{Fecha Fin Anterior} = \text{Último instante del mes anterior} = 2026-08-31T23:59:59Z$

---

### 2.2 Modalidad B: Mismo Período Equivalente Transcurrido (*Like-for-Like* / *MTD Equivalent*)

Utilizado obligatoriamente cuando el período actual se encuentra en curso (ej. El día de hoy es el 12 de Octubre y se evalúa el mes actual).

> **PROBLEMA A RESOLVER:**  
> Si se compara el mes de Octubre en curso (12 días transcurridos) contra el mes de Septiembre completo (30 días), la variación porcentual mostrará una caída ficticia del -60%, alarmando erróneamente a la gerencia.

#### Algoritmo Like-for-Like:
Se calcula la duración exacta transcurrida en milisegundos ($D$) y se aplica el mismo intervalo equivalente en el período anterior:
* $\text{Inicio Actual} = 2026-10-01T00:00:00$
* $\text{Fin Actual} = 2026-10-12T21:15:00$ (Día 12 a las 21:15)
* $\text{Duración Transcurrida} = 11 \text{ días}, 21 \text{ horas}, 15 \text{ minutos}$
* **Ventana de Comparación Anterior:**
  - $\text{Inicio Anterior} = 2026-09-01T00:00:00$
  - $\text{Fin Anterior} = 2026-09-12T21:15:00$ (Exactamente los primeros 12 días equivalentes de Septiembre).

---

### 2.3 Algoritmo Oficial de Variación Porcentual y Manejo de Casos Límite

Dada la métrica en el período actual ($V_{\text{current}}$) y en el período previo ($V_{\text{previous}}$):

$$\Delta\% = \frac{V_{\text{current}} - V_{\text{previous}}}{|V_{\text{previous}}|} \times 100$$

#### Matriz de Casos de Borde (Edge Cases):

| $V_{\text{previous}}$ | $V_{\text{current}}$ | $\Delta\%$ Calculado | `trend` | Código de Estado (`comparisonStatus`) | Interpretación de Negocio |
| :---: | :---: | :---: | :---: | :--- | :--- |
| $> 0$ | $> 0$ | Valor numérico real | `UP` o `DOWN` | `NORMAL` | Crecimiento o decremento estándar. |
| $0.00$ | $> 0$ | **`null`** o `+100.0%` (etiquetado) | `NEW_GROWTH` | `ZERO_PREVIOUS_VALUE` | No existían ventas previas; el crecimiento es infinito. Retornar `null` previene inconsistencias numéricas. |
| $> 0$ | $0.00$ | **`-100.0%`** | `DOWN` | `TOTAL_DROP` | Caída total de ventas en el período evaluado. |
| $0.00$ | $0.00$ | **`0.0%`** | `NEUTRAL` | `NO_ACTIVITY_BOTH_PERIODS` | Sin ventas en ninguno de los dos períodos. |
| `null` | Cualquier valor | **`null`** | `UNKNOWN` | `INSUFFICIENT_HISTORICAL_DATA` | No existen registros históricos en la base de datos para comparar. |

---

## 3. Implementación de Referencia en TypeScript (Servicio de Métricas)

La siguiente clase de utilidad encapsula la lógica algorítmica para su integración directa en el backend NestJS:

```typescript
export interface MetricComparisonResult {
  currentValue: number;
  previousValue: number | null;
  changePercentage: number | null;
  trend: 'UP' | 'DOWN' | 'NEUTRAL' | 'NEW_GROWTH' | 'UNKNOWN';
  comparisonStatus: string;
}

export class FinancialMetricsCalculator {
  /**
   * Calcula de forma segura la variación porcentual entre dos valores financieros.
   */
  public static calculateVariation(
    current: number,
    previous: number | null,
  ): MetricComparisonResult {
    // Caso: No existe historia previa
    if (previous === null || previous === undefined) {
      return {
        currentValue: current,
        previousValue: null,
        changePercentage: null,
        trend: 'UNKNOWN',
        comparisonStatus: 'INSUFFICIENT_HISTORICAL_DATA',
      };
    }

    // Caso: Ambos en cero
    if (previous === 0 && current === 0) {
      return {
        currentValue: 0,
        previousValue: 0,
        changePercentage: 0.0,
        trend: 'NEUTRAL',
        comparisonStatus: 'NO_ACTIVITY_BOTH_PERIODS',
      };
    }

    // Caso: Período anterior en cero y actual con ventas (Crecimiento nuevo)
    if (previous === 0 && current > 0) {
      return {
        currentValue: current,
        previousValue: 0,
        changePercentage: null, // Evita división por cero (Infinity)
        trend: 'NEW_GROWTH',
        comparisonStatus: 'ZERO_PREVIOUS_VALUE',
      };
    }

    // Caso: Caída total a cero
    if (previous > 0 && current === 0) {
      return {
        currentValue: 0,
        previousValue: previous,
        changePercentage: -100.0,
        trend: 'DOWN',
        comparisonStatus: 'TOTAL_DROP',
      };
    }

    // Caso estándar
    const rawChange = ((current - previous) / Math.abs(previous)) * 100;
    const roundedChange = Math.round(rawChange * 100) / 100; // 2 decimales

    let trend: 'UP' | 'DOWN' | 'NEUTRAL' = 'NEUTRAL';
    if (roundedChange > 0) trend = 'UP';
    else if (roundedChange < 0) trend = 'DOWN';

    return {
      currentValue: current,
      previousValue: previous,
      changePercentage: roundedChange,
      trend,
      comparisonStatus: 'NORMAL',
    };
  }

  /**
   * Genera el rango de fechas equivalente para comparación Like-for-Like.
   */
  public static getLikeForLikeRange(
    startDate: Date,
    endDate: Date,
  ): { previousStart: Date; previousEnd: Date } {
    const durationMs = endDate.getTime() - startDate.getTime();

    // Desplazamiento mensual equivalente manteniendo el día del mes
    const previousStart = new Date(startDate);
    previousStart.setMonth(previousStart.getMonth() - 1);

    const previousEnd = new Date(previousStart.getTime() + durationMs);

    return { previousStart, previousEnd };
  }
}
```

---

## 4. Dictamen del Financial Systems Architect

> **RESOLUCIÓN Y APROBACIÓN TÉCNICA:**  
> 1. Queda formalizada la política de **Ingreso Devengado condicionado a `PaymentStatus.APPROVED`**.  
> 2. Se ratifica el principio de **Inmutabilidad Histórica**: las devoluciones se imputan en la fecha de reembolso (`refunded_at`) como cuenta de contra-ingreso y nunca modifican períodos contables previos.  
> 3. El motor analítico debe implementar la comparación **Like-for-Like** para periodos en curso y el calculador seguro de variación porcentual para blindar el sistema contra divisiones por cero.
