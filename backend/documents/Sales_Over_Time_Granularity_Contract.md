# ESPECIFICACIÓN TÉCNICA: CONTRATO DE GRANULARIDAD TEMPORAL Y PARTICIONAMIENTO
## Endpoint de Series Temporales (`SalesOverTime`) — Módulo de Analítica y Dashboard

**Rol:** Principal Data Architect & API Designer  
**Especialidad:** Series Temporales, Agregación Financiera de Negocio y Particionamiento de Datos  
**Proyecto:** Enterprise Digital Transform — Backend Core  
**Fecha de Emisión:** 14 de Octubre de 2026  
**Documento Oficial:** `backend/documents/Sales_Over_Time_Granularity_Contract.md`  
**Estado:** Aprobado / Especificación de Arquitectura de Datos  

---

## 1. Resumen Ejecutivo y Marco de Decisión Arquitectónica

El presente documento formaliza el contrato técnico de granularidad temporal para el endpoint de series temporales (`GET /api/v1/dashboard/sales-over-time` y sección `salesOverTime` en `/api/v1/dashboard/overview`), resolviendo de manera definitiva la discrepancia de agrupamiento entre las historias de usuario de negocio y las propuestas técnicas previas, y estableciendo las reglas matemáticas y de particionamiento cronológico sin solapamientos ni pérdida de datos.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        PRINCIPIOS DE ARQUITECTURA TEMPORAL                             │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ 1. Exhaustividad Colectiva (No Data Gaps):                                             │
│    La unión de todos los intervalos temporales cubre el 100% del período solicitado.   │
│    Ninguna transacción queda en el limbo entre buckets.                                │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ 2. Exclusión Mutua (No Overlaps / Zero Double-Counting):                               │
│    Intervalos semi-abiertos estandarizados: [startUtc, endUtcExclusive).               │
│    Una transacción imputada en un milisegundo t pertenece a exactamente UN bucket.     │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ 3. Zona Horaria Canónica de Negocio:                                                   │
│    Cálculo de límites de corte calendario fijados en la zona horaria del negocio        │
│    (America/El_Salvador, UTC-6), persistidos y comunicados en UTC (ISO 8601).          │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ 4. Determinismo y Relleno de Ceros (Zero-Filling):                                     │
│    Si en un bucket temporal no ocurren transacciones, se retorna el punto con          │
│    revenue: 0.00 y salesCount: 0. Prohibido omitir intervalos vacíos.                  │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Resolución de la Discrepancia: US-52 vs TDD

### 2.1 Origen del Conflicto
* **Historia de Usuario US-52:** Requería una gráfica visualmente limpia y ejecutiva para la vista mensual del dashboard, recomendando agrupar las ventas del mes por **semanas** (`WEEK`) para evitar la saturación visual de 28 a 31 barras/puntos en pantallas de gestión o móviles.
* **Documento TDD Preliminar:** Proponía granularidad diaria (`DAY`) para la vista mensual, buscando mayor resolución analítica y simplicidad de cálculo.

### 2.2 Dictamen de Arquitectura Aprobado
Se establece un **Mapeo Automático de Granularidad por Defecto con Capacidad de Sobrescritura Controlada**:

1. **Comportamiento por Defecto (Executive Experience):**
   * Cuando el cliente selecciona el período `MONTH` sin especificar `granularity`, la API responde automáticamente con **granularidad `WEEK` (semanas particionadas del mes)**, satisfaciendo la directriz ejecutiva de US-52.
2. **Capacidad de Desglose Operativo (Audit Drilldown):**
   * El cliente frontend/analista puede enviar explícitamente `granularity=DAY` en una consulta con `period=MONTH` si requiere auditar picos transaccionales día por día (conciliando la necesidad del TDD).
3. **Mapeo Predecible para Otros Períodos:**
   * Cada período del dashboard (`TODAY`, `WEEK`, `MONTH`, `YEAR`, `CUSTOM`) posee una granularidad natural óptima por defecto, protegiendo al motor de base de datos contra agrupamientos inadecuados (ej. agrupar 1 año por horas generaría 8,760 puntos, impactando severamente el rendimiento y la UI).

---

## 3. Matriz de Mapeo de Granularidad Temporal

La siguiente matriz define la relación contractual entre el filtro de período seleccionado (`period`), las granularidades permitidas, la granularidad inyectada por defecto y la cantidad de puntos resultantes (`cardinalidad`):

| Período Solicitado (`period`) | Granularidad por Defecto | Granularidades Permitidas (`granularity`) | Cardinalidad de Puntos (`points.length`) | Descripción del Bucket | Justificación de Negocio / UX |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **`TODAY`** | **`HOUR`** | `HOUR` | Exactamente **24 puntos** (00:00 a 23:00) | Bloques de 1 hora reloj en la zona de negocio (UTC-6) | Monitoreo intradía en tiempo real para gerentes de tienda y despacho. |
| **`WEEK`** | **`DAY`** | `DAY` | Exactamente **7 puntos** (Lunes a Domingo) | Días calendario locales completos | Comparativa estándar semanal de lunes a domingo. |
| **`MONTH`** | **`WEEK`** *(US-52)* | **`WEEK`**, `DAY` | • `WEEK`: **4 a 6 puntos**<br>• `DAY`: **28 a 31 puntos** | Semanas particionadas del mes (corte estricto) o días | Vista ejecutiva balanceada sin ruido visual; expandible a diario. |
| **`YEAR`** | **`MONTH`** | **`MONTH`**, `QUARTER` | Exactamente **12 puntos** (Enero a Diciembre) | Meses calendario completos | Análisis macrofinanciero de estacionalidad anual. |
| **`CUSTOM`** | **Automática según $\Delta t$** | `HOUR`, `DAY`, `WEEK`, `MONTH` | Controlada (1 a 60 puntos aprox.) | Dinámica: $\le 2$ días $\rightarrow$ `HOUR`; $3\text{--}90$ días $\rightarrow$ `DAY`; $>90$ días $\rightarrow$ `WEEK`/`MONTH` | Adaptabilidad analítica protegiendo los topes de rendimiento anti-DoS. |

---

## 4. Reglas de Partición para la Vista Mensual por Semanas (`MONTH`)

### 4.1 Definición Matemática de Particiones de Mes por Semanas
La mayor fuente de errores en sistemas de BI radica en utilizar semanas ISO puras (`ISO-8601`, siempre de lunes a domingo) para meses calendario, ya que una semana ISO suele cruzar el límite entre dos meses (ej. lunes 30 y martes 31 de marzo en Semana 14, pero miércoles 1 a domingo 5 de abril también en Semana 14). Si se agrupa ciegamente por `ISO week`, las transacciones de marzo se mezclan con abril, rompiendo la cuadratura contable del mes.

#### Regla Oficial: Semanas Calendario Particionadas con Corte Estricto de Mes
Para el período `MONTH`, la serie se divide en **semanas calendario naturales particionadas estrictamente en los límites del mes**:
1. **Límite de Inicio del Mes ($D_1$):**
   * El mes siempre inicia el día 1 a las `00:00:00.000` hora local (`2026-10-01T06:00:00.000Z`).
2. **Primera Partición (`Semana 1`):**
   * Comprende desde el día 1 del mes hasta el primer domingo inmediatamente posterior (o hasta el último día del mes si este culmina antes del domingo). Si el día 1 es domingo, la Semana 1 consta exactamente de 1 día.
3. **Particiones Intermedias (`Semana 2`, `Semana 3`, ...):**
   * Bloques estándar completos de 7 días, desde el lunes `00:00:00.000` hasta el domingo siguiente a las `23:59:59.999` hora local.
4. **Última Partición (`Semana Final`):**
   * Comprende desde el último lunes del mes hasta el último día calendario del mes a las `23:59:59.999` hora local. Si el mes no termina en domingo, es una semana parcial (de 1 a 6 días).

```
Ejemplo Calendario: Octubre 2026 (Zona Horaria: America/El_Salvador UTC-6)
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ Jueves 1 Octubre ──────────► Domingo 4 Octubre      : Semana 1 (Parcial: 4 días)       │
│ Lunes 5 Octubre  ──────────► Domingo 11 Octubre     : Semana 2 (Completa: 7 días)      │
│ Lunes 12 Octubre ──────────► Domingo 18 Octubre     : Semana 3 (Completa: 7 días)      │
│ Lunes 19 Octubre ──────────► Domingo 25 Octubre     : Semana 4 (Completa: 7 días)      │
│ Lunes 26 Octubre ──────────► Sábado 31 Octubre      : Semana 5 (Parcial: 6 días)       │
└────────────────────────────────────────────────────────────────────────────────────────┘
TOTAL DÍAS AUDITADOS: 4 + 7 + 7 + 7 + 6 = 31 DÍAS (100% Cobertura exacta del mes de Octubre)
```

### 4.2 Garantías Matemáticas de Inmutabilidad Contable
1. **Suma Idéntica al Total de Cabecera:**
   $$\sum_{i=1}^{N} \text{points}[i].\text{revenue} \equiv \text{summary.totalRevenue.currentValue}$$
   $$\sum_{i=1}^{N} \text{points}[i].\text{salesCount} \equiv \text{summary.salesCount.currentValue}$$
2. **Cero Doble Contabilidad ($A \cap B = \emptyset$):**
   Para cualquier par de buckets contiguos $B_k = [t_{start, k}, t_{end, k})$ y $B_{k+1} = [t_{start, k+1}, t_{end, k+1})$:
   $$t_{end, k} \equiv t_{start, k+1}$$
   La condición de exclusión estricta `$order.created_at >= t_start AND $order.created_at < t_endExclusive` garantiza que ninguna transacción se sume dos veces.

---

## 5. Especificación del Contrato JSON de Salida (`SalesOverTime`)

El shape de salida unifica los metadatos de contexto temporal con los vectores agregados de series de tiempo:

### 5.1 Estructura Completa del Payload

```json
{
  "success": true,
  "statusCode": 200,
  "data": {
    "granularity": "WEEK",
    "timezone": "America/El_Salvador",
    "period": {
      "name": "MONTH",
      "startUtc": "2026-10-01T06:00:00.000Z",
      "endUtcExclusive": "2026-11-01T06:00:00.000Z",
      "localStartDate": "2026-10-01",
      "localEndDate": "2026-10-31"
    },
    "currency": "USD",
    "summaryTotals": {
      "totalRevenue": 48250.75,
      "totalSalesCount": 612
    },
    "points": [
      {
        "index": 1,
        "bucket": "Semana 1",
        "label": "01 Oct - 04 Oct",
        "startUtc": "2026-10-01T06:00:00.000Z",
        "endUtcExclusive": "2026-10-05T06:00:00.000Z",
        "isPartial": true,
        "daysCount": 4,
        "revenue": 6840.00,
        "salesCount": 85,
        "averageTicket": 80.47
      },
      {
        "index": 2,
        "bucket": "Semana 2",
        "label": "05 Oct - 11 Oct",
        "startUtc": "2026-10-05T06:00:00.000Z",
        "endUtcExclusive": "2026-10-12T06:00:00.000Z",
        "isPartial": false,
        "daysCount": 7,
        "revenue": 14200.00,
        "salesCount": 180,
        "averageTicket": 78.89
      },
      {
        "index": 3,
        "bucket": "Semana 3",
        "label": "12 Oct - 18 Oct",
        "startUtc": "2026-10-12T06:00:00.000Z",
        "endUtcExclusive": "2026-10-19T06:00:00.000Z",
        "isPartial": false,
        "daysCount": 7,
        "revenue": 11150.25,
        "salesCount": 142,
        "averageTicket": 78.52
      },
      {
        "index": 4,
        "bucket": "Semana 4",
        "label": "19 Oct - 25 Oct",
        "startUtc": "2026-10-19T06:00:00.000Z",
        "endUtcExclusive": "2026-10-26T06:00:00.000Z",
        "isPartial": false,
        "daysCount": 7,
        "revenue": 9860.50,
        "salesCount": 125,
        "averageTicket": 78.88
      },
      {
        "index": 5,
        "bucket": "Semana 5",
        "label": "26 Oct - 31 Oct",
        "startUtc": "2026-10-26T06:00:00.000Z",
        "endUtcExclusive": "2026-11-01T06:00:00.000Z",
        "isPartial": true,
        "daysCount": 6,
        "revenue": 6200.00,
        "salesCount": 80,
        "averageTicket": 77.50
      }
    ]
  }
}
```

### 5.2 Diccionario del Contrato de Datos

| Campo | Tipo | Ejemplo | Descripción |
| :--- | :---: | :--- | :--- |
| `granularity` | `string` | `"WEEK"` | Granularidad aplicada al agrupamiento (`HOUR`, `DAY`, `WEEK`, `MONTH`). |
| `timezone` | `string` | `"America/El_Salvador"` | Zona IANA oficial empleada para delimitar los días/semanas. |
| `period.startUtc` | `string (ISO 8601)` | `"2026-10-01T06:00:00.000Z"` | Inicio UTC exacto inclusivo de la serie total. |
| `period.endUtcExclusive`| `string (ISO 8601)` | `"2026-11-01T06:00:00.000Z"` | Fin UTC exacto exclusivo de la serie total. |
| `points[].index` | `number` | `1` | Índice ordinal secuencial del punto en la gráfica (1-based). |
| `points[].bucket` | `string` | `"Semana 1"` | Identificador formal del intervalo de agrupación. |
| `points[].label` | `string` | `"01 Oct - 04 Oct"` | Etiqueta amigable lista para el eje X de la UI. |
| `points[].startUtc` | `string (ISO 8601)` | `"2026-10-01T06:00:00.000Z"` | Marca de tiempo UTC inicial del punto (inclusiva). |
| `points[].endUtcExclusive` | `string (ISO 8601)` | `"2026-10-05T06:00:00.000Z"` | Marca de tiempo UTC final del punto (exclusiva). |
| `points[].isPartial` | `boolean` | `true` | Bandera que indica si el bucket tiene menos de 7 días por corte mensual. |
| `points[].daysCount` | `number` | `4` | Cantidad de días contenidos en el bucket (útil para promedios diarios ponderados). |
| `points[].revenue` | `number` | `6840.00` | Suma de ingresos contabilizables con 2 decimales redondeados. |
| `points[].salesCount` | `number` | `85` | Número entero de órdenes contabilizables en el intervalo. |
| `points[].averageTicket`| `number \| null` | `80.47` | Ticket promedio del intervalo ($0$ órdenes devuelven `null`). |

---

## 6. Algoritmo Canónico de Generación de Intervalos (TypeScript Reference)

Para implementación directa en el servicio de backend (`DashboardService` / `TimeSeriesService`), se define el siguiente algoritmo canónico que garantiza el particionamiento estricto:

```typescript
export interface TimeSeriesBucketInterval {
  index: number;
  bucket: string;
  label: string;
  startUtc: Date;
  endUtcExclusive: Date;
  isPartial: boolean;
  daysCount: number;
}

/**
 * Genera particiones mensuales divididas por semanas con corte estricto al inicio y fin de mes.
 * Zona horaria de referencia: America/El_Salvador (UTC-6)
 */
export function generateMonthWeeklyBuckets(year: number, monthIndex: number): TimeSeriesBucketInterval[] {
  // monthIndex: 0 = Enero, 9 = Octubre, etc.
  const buckets: TimeSeriesBucketInterval[] = [];
  
  // 1. Obtener número de días del mes
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  
  let currentDay = 1;
  let weekNumber = 1;
  
  while (currentDay <= daysInMonth) {
    const startDay = currentDay;
    
    // Determinar día de la semana para startDay (0 = Domingo, 1 = Lunes, ..., 6 = Sábado)
    // Se proyecta la fecha en el calendario local
    const startDateLocal = new Date(year, monthIndex, startDay);
    const dayOfWeek = startDateLocal.getDay(); // 0 es Domingo
    
    // Si la semana termina en Domingo: días restantes hasta el domingo
    // Si dayOfWeek == 0 (Domingo), el domingo es hoy (días hasta domingo = 0)
    // Si dayOfWeek == 1 (Lunes), el domingo es en 6 días
    const daysToSunday = dayOfWeek === 0 ? 0 : 7 - dayOfWeek;
    let endDay = startDay + daysToSunday;
    
    // Corte estricto al fin de mes: no puede superar daysInMonth
    if (endDay > daysInMonth) {
      endDay = daysInMonth;
    }
    
    const daysCount = endDay - startDay + 1;
    const isPartial = daysCount < 7;
    
    // Crear fechas UTC equivalentes a 00:00:00 local (inicio) y 00:00:00 del día siguiente (fin exclusivo)
    // En UTC-6: 00:00:00 local = 06:00:00 UTC
    const startUtc = new Date(Date.UTC(year, monthIndex, startDay, 6, 0, 0, 0));
    
    // Fin exclusivo: inicio del día (endDay + 1)
    const endUtcExclusive = new Date(Date.UTC(year, monthIndex, endDay + 1, 6, 0, 0, 0));
    
    buckets.push({
      index: weekNumber,
      bucket: `Semana ${weekNumber}`,
      label: `${String(startDay).padStart(2, '0')} ${getMonthAbbr(monthIndex)} - ${String(endDay).padStart(2, '0')} ${getMonthAbbr(monthIndex)}`,
      startUtc,
      endUtcExclusive,
      isPartial,
      daysCount,
    });
    
    currentDay = endDay + 1;
    weekNumber++;
  }
  
  return buckets;
}

function getMonthAbbr(monthIndex: number): string {
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  return months[monthIndex] ?? '';
}
```

---

## 7. Directrices para Integración con SQL / TypeORM

Para ejecutar la agregación en PostgreSQL sin riesgo de desfase horario ni pérdida de índices:

1. **Agrupación en Base de Datos con Sentencia CASE / Intervalos:**
   En lugar de recurrir a funciones propietarias `DATE_TRUNC('week', ...)` que forzarían el estándar ISO e ignorarían los límites del mes, la consulta TypeORM debe proyectar los límites de los buckets calculados en memoria como parámetros parametrizados en una consulta condicional `FILTER (WHERE created_at >= :bStart AND created_at < :bEnd)` o mediante una tabla al vuelo de rangos con `LEFT JOIN`:

```sql
SELECT
  b.bucket_name,
  b.start_utc,
  b.end_utc,
  COALESCE(SUM(o.total_amount), 0.00) AS revenue,
  COALESCE(COUNT(o.id), 0) AS sales_count
FROM (
  VALUES 
    ('Semana 1', '2026-10-01 06:00:00+00'::timestamptz, '2026-10-05 06:00:00+00'::timestamptz),
    ('Semana 2', '2026-10-05 06:00:00+00'::timestamptz, '2026-10-12 06:00:00+00'::timestamptz),
    ('Semana 3', '2026-10-12 06:00:00+00'::timestamptz, '2026-10-19 06:00:00+00'::timestamptz),
    ('Semana 4', '2026-10-19 06:00:00+00'::timestamptz, '2026-10-26 06:00:00+00'::timestamptz),
    ('Semana 5', '2026-10-26 06:00:00+00'::timestamptz, '2026-11-01 06:00:00+00'::timestamptz)
) AS b(bucket_name, start_utc, end_utc)
LEFT JOIN orders o 
  ON o.created_at >= b.start_utc 
 AND o.created_at < b.end_utc
 AND o.status NOT IN ('CANCELLED')
 AND (o.branch_id = :branchId OR :branchId IS NULL)
GROUP BY b.bucket_name, b.start_utc, b.end_utc
ORDER BY b.start_utc ASC;
```

**Ventajas de esta Arquitectura:**
* **Zero-Filling Automático:** Gracias al `LEFT JOIN`, los buckets con 0 ventas se retornan con `revenue: 0.00` y `sales_count: 0`.
* **Uso Pleno de Índices:** Respeta los índices B-Tree en `orders(created_at, status)` al ser una comparación de rango directo (`sargable query`), sin transformar columnas mediante funciones de fecha que anulan el índice.
* **Hermeticidad Temporal:** No existe riesgo de solapamiento de transacciones en los milisegundos de cambio de semana.
