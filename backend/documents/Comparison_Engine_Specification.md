# ESPECIFICACIÓN TÉCNICA DEL MOTOR DE COMPARATIVAS Y MÉTRICAS
## Motor de Variación Cuantitativa, Semántica de Tendencias y Manejo de Denominador Cero

**Rol:** Senior QA Automation Engineer & UI/UX Data Contract Architect  
**Proyecto:** Enterprise Digital Transform — Backend Core  
**Fecha de Emisión:** 13 de Octubre de 2026  
**Documento Oficial:** `backend/documents/Comparison_Engine_Specification.md`  

---

## 1. Resumen Ejecutivo y Principios de Diseño

El presente documento formaliza la especificación técnica, las políticas matemáticas y el contrato de datos del **Motor de Comparativas del Dashboard** (`ComparisonEngine`), encargado de derivar ventanas temporales históricas, calcular variaciones cuantitativas seguras y suministrar etiquetas semánticas para los tableros de control ejecutivos y operacionales.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                    PRINCIPIOS ARQUITECTÓNICOS FUNDAMENTALES                  │
├──────────────────────────────────────────────────────────────────────────────┤
│ 1. Ventana Única Centralizada:                                               │
│    Todas las tarjetas (Ingresos, Ventas, Ticket) consumen exactamente la     │
│    misma ventana temporal derivada [startUtc, endUtcExclusive).              │
├──────────────────────────────────────────────────────────────────────────────┤
│ 2. Aritmética Decimal de Alta Fidelidad (Decimal.js):                        │
│    Queda terminantemente prohibido el uso de flotantes binarios IEEE 754.    │
│    Redondeo contable obligatorio ROUND_HALF_UP a 2 decimales.               │
├──────────────────────────────────────────────────────────────────────────────┤
│ 3. Cero Denominador Seguro:                                                  │
│    Prohibición absoluta de Infinity, -Infinity o NaN en los payloads JSON.   │
│    Retorno de null / 0 y etiquetas estandarizadas 'N_A' ante base cero.      │
├──────────────────────────────────────────────────────────────────────────────┤
│ 4. Tratamiento Algebraico de Ingresos Negativos:                             │
│    Uso del valor absoluto |previousValue| en el divisor para garantizar      │
│    la coherencia del sentido financiero ante devoluciones y pérdidas netas.  │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Semántica del Objeto `comparison` en la API RESTful

El bloque `comparison` expuesto en la raíz del payload `/api/v1/dashboard/overview` y endpoints relacionados sigue una estructura unificada, predecible e interoperable con bibliotecas frontend:

### 2.1 Definición del Esquema JSON / DTO

```typescript
export class ComparisonInfoDto {
  /** Modalidad o regla de comparación solicitada */
  mode: ComparisonType; // 'LIKE_FOR_LIKE' | 'PREVIOUS_PERIOD' | 'NONE'

  /** Alias retrocompatible para integraciones legadas */
  type: ComparisonType;

  /** Timestamp UTC exacto del inicio de la ventana de comparación (inclusivo) */
  startDate?: string; // ISO 8601 UTC

  /** Timestamp UTC exacto del fin de la ventana de comparación (exclusivo) */
  endDate?: string; // ISO 8601 UTC

  /** Fecha de inicio local canónica en la zona de negocio (YYYY-MM-DD) */
  formattedStartDate?: string;

  /** Fecha de fin local inclusiva canónica en la zona de negocio (YYYY-MM-DD) */
  formattedEndDate?: string;

  /** Etiqueta descriptiva dinámica derivada del período para renderizado en UI */
  label?: string;

  /** Etiqueta compacta para chips o insignias de estado en pantallas móviles */
  shortLabel?: string;

  /** Indicador booleano que certifica si existen datos históricos válidos */
  isAvailable: boolean;
}
```

### 2.2 Generación Dinámica de Etiquetas (Sin Hardcodes)

Para evitar etiquetas estáticas o engañosas (como rotular "vs mes pasado" cuando el usuario seleccionó una semana o un rango personalizado), la utilidad [`buildDynamicComparisonLabel`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/dashboard/utils/trend-calculator.util.ts) infiere dinámicamente las cadenas:

| Período Solicitado | Modalidad | Formato de `label` Generado | Formato de `shortLabel` | Ejemplo de Salida |
| :--- | :--- | :--- | :--- | :--- |
| **`TODAY`** | `PREVIOUS_PERIOD` | `vs. día anterior ({D} de {mes} de {YYYY})` | `vs. ayer` | `"vs. día anterior (11 de octubre de 2026)"` |
| **`WEEK`** | `PREVIOUS_PERIOD` | `vs. semana anterior ({start} al {end})` | `vs. sem. anterior` | `"vs. semana anterior (2026-10-05 al 2026-10-11)"` |
| **`MONTH`** (Completo) | `PREVIOUS_PERIOD` | `vs. mes anterior ({mes} {YYYY})` | `vs. {mes_abr}.` | `"vs. mes anterior (septiembre 2026)"` |
| **`MONTH`** (MTD en curso) | `LIKE_FOR_LIKE` | `vs. período equivalente del mes anterior ({start} al {end})` | `vs. mes ant. (equiv.)` | `"vs. período equivalente del mes anterior (2026-09-01 al 2026-09-12)"` |
| **`YEAR`** (Completo) | `PREVIOUS_PERIOD` | `vs. año anterior ({YYYY})` | `vs. {YYYY}` | `"vs. año anterior (2025)"` |
| **`YEAR`** (YTD en curso) | `LIKE_FOR_LIKE` | `vs. período equivalente del año anterior ({start} al {end})` | `vs. {YYYY} (equiv.)` | `"vs. período equivalente del año anterior (2025-01-01 al 2025-10-12)"` |
| **`CUSTOM`** | Cualquiera | `vs. período anterior contiguo ({start} al {end})` | `vs. {dd/mm}-{dd/mm}` | `"vs. período anterior contiguo (2026-10-07 al 2026-10-09)"` |
| Cualquiera | **`NONE`** | `Sin comparación activa` | `Sin comp.` | `"Sin comparación activa"` |

---

## 3. Aritmética de Decimales Seguros y Redondeo Financiero

### 3.1 Vulnerabilidades de Coma Flotante Binaria (IEEE 754) en JavaScript

El tipo primitivo `Number` almacena valores en formato de doble precisión (64 bits, IEEE 754), provocando errores sistemáticos de aproximación binaria inaceptables en sistemas contables:

```typescript
// Fallo clásico en coma flotante nativa:
1.4 - 1.2 === 0.19999999999999996; // ERROR: Debería ser 0.20
Math.round(1.005 * 100) / 100 === 1; // ERROR: Debería redondear a 1.01
0.1 + 0.2 === 0.30000000000000004; // ERROR: Debería ser 0.30
```

### 3.2 Implementación con `Decimal.js` y Redondeo Comercial

Se establece la configuración global en [`metric-calculator.util.ts`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/dashboard/utils/metric-calculator.util.ts):

```typescript
Decimal.set({
  precision: 28, // 28 dígitos significativos (IEEE decimal128)
  rounding: Decimal.ROUND_HALF_UP, // Redondeo comercial: 0.5 hacia arriba
  toExpNeg: -7,
  toExpPos: 21,
});
```

* **Diferencia Absoluta:**
  $$\text{absoluteChange} = \text{toDecimal}(V_{\text{current}}) - \text{toDecimal}(V_{\text{previous}})$$
  Redondeado a 2 decimales mediante `.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()`.
* **Variación Porcentual:**
  $$\Delta\% = \left(\frac{V_{\text{current}} - V_{\text{previous}}}{|V_{\text{previous}}|}\right) \times 100$$
  Redondeado a 2 decimales con signo explícito (`+15.40%`, `-20.00%`, `0.00%`).

---

## 4. Políticas ante Denominador Cero y Matriz de Casos Límite

Cuando el denominador ($V_{\text{previous}}$) es igual a cero, la división matemática estándar está indefinida. Se implementa la siguiente matriz exhaustiva de resolución:

| Caso | Condición Matemática | $\Delta\%$ Retornado | Etiqueta `formattedChange` | Indicador `indicator` | Tendencia `trend` | Estado Contable `status` |
| :---: | :--- | :---: | :---: | :---: | :---: | :--- |
| **A** | $V_{\text{curr}} = 0$, $V_{\text{prev}} > 0$ | `-100.00` | `-100.00%` | `PERCENTAGE` | **`DOWN`** | `TOTAL_DROP` |
| **B** | $V_{\text{curr}} > 0$, $V_{\text{prev}} = 0$ | **`null`** (o `0`) | `N_A` | `N_A` | **`N_A`** | `ZERO_PREVIOUS_VALUE` |
| **C.1** | $V_{\text{curr}} < 0$, $V_{\text{prev}} > 0$ | Valor real ($< 0$) | String negativo | `PERCENTAGE` | **`DOWN`** | `NORMAL` |
| **C.2** | $V_{\text{curr}} > 0$, $V_{\text{prev}} < 0$ | Valor real ($> 0$) | String positivo | `PERCENTAGE` | **`UP`** | `NORMAL` |
| **C.3** | $V_{\text{curr}} < 0$, $V_{\text{prev}} < 0$, $V_{\text{curr}} > V_{\text{prev}}$ | Valor real ($> 0$) | String positivo | `PERCENTAGE` | **`UP`** | `NORMAL` |
| **C.4** | $V_{\text{curr}} < 0$, $V_{\text{prev}} < 0$, $V_{\text{curr}} < V_{\text{prev}}$ | Valor real ($< 0$) | String negativo | `PERCENTAGE` | **`DOWN`** | `NORMAL` |
| **D** | $V_{\text{curr}} = 0$, $V_{\text{prev}} = 0$ | `0` (o `null`) | `0.00%` (o `N_A`) | `PERCENTAGE` / `N_A` | **`FLAT`** | `NO_ACTIVITY_BOTH_PERIODS` |
| **E** | $V_{\text{curr}} = V_{\text{prev}} \neq 0$ | `0.00` | `0.00%` | `PERCENTAGE` | **`FLAT`** | `NORMAL` |
| **F** | $V_{\text{prev}} = \text{null}$ o $V_{\text{curr}} = \text{null}$ | **`null`** | `N_A` | `N_A` | **`N_A`** | `INSUFFICIENT_HISTORICAL_DATA` |

---

## 5. Tratamiento de Ingresos Netos Negativos por Devoluciones

En contabilidad financiera basada en devengo (*Accrual Accounting*), los reembolsos aprobados en un mes por pedidos de meses anteriores se reconocen como deducciones contra-ingreso en la fecha de la devolución.

### 5.1 Justificación Matemática del Divisor $|V_{\text{previous}}|$

Si no se utilizara el valor absoluto en el divisor, se produciría una inversión errónea del signo:
$$\frac{V_{\text{curr}} - V_{\text{prev}}}{V_{\text{prev}}} = \frac{-30 - (-100)}{-100} = \frac{+70}{-100} = -70\% \quad \text{(¡ERROR: Reportaría caída cuando la pérdida disminuyó en \$70!)}$$

Aplicando la regla contable con magnitud absoluta:
$$\Delta\% = \frac{V_{\text{curr}} - V_{\text{prev}}}{|V_{\text{prev}}|} = \frac{+70}{|-100|} = \frac{+70}{100} = +70.00\% \quad \text{(¡CORRECTO: Tendencia UP, mejora contable de \$70)}$$

---

## 6. Verificación y Cobertura QA (Jest)

La suite de pruebas automatizadas en [`metric-calculator.spec.spec.ts`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/dashboard/utils/metric-calculator.spec.spec.ts) ejecuta sistemáticamente los 6 casos de borde requeridos:

```bash
# Ejecución oficial con pnpm
pnpm jest src/module/dashboard/utils/metric-calculator.spec.spec.ts
```

Resultados obtenidos:
* **Caso A:** Validación de colapso a 0 $\rightarrow$ `-100.00%`, `DOWN`, `status: TOTAL_DROP`.
* **Caso B:** Validación de base 0 $\rightarrow$ `percentageChange: null`, `indicator: N_A`, `trend: N_A`.
* **Caso C:** Validación de las 4 combinaciones de ingresos negativos por devoluciones.
* **Caso D:** Validación de 0 vs 0 $\rightarrow$ `absoluteChange: 0`, `percentageChange: 0`, `trend: FLAT`.
* **Caso E:** Validación de cambio igual a cero $\rightarrow$ `0.00%`, `FLAT`, badge neutral.
* **Caso F:** Validación de rangos incompletos $\rightarrow$ `N_A`, `isAvailable: false`.

---

## 7. Aprobación y Dictamen Arquitectónico

> **DICTAMEN OFICIAL:**  
> Las implementaciones de [`metric-calculator.util.ts`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/dashboard/utils/metric-calculator.util.ts), [`trend-calculator.util.ts`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/dashboard/utils/trend-calculator.util.ts) y [`comparison-period.service.ts`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/dashboard/services/comparison-period.service.ts) satisfacen íntegramente las normas internacionales de auditoría financiera, garantizando cero excepciones de división por cero y compatibilidad total con el frontend administrativo.
