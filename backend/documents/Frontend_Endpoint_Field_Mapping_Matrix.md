# Matriz de Mapeo de Campos y Contrato API para Frontend (Dashboard Overview)

**Documento:** `Frontend_Endpoint_Field_Mapping_Matrix.md`  
**Endpoint Canónico:** `GET /api/v1/dashboard/overview`  
**Versión de API:** `v1`  
**Aislamiento y Autenticación:** `Bearer JWT`, Permiso `dashboard:read`, Scoping RBAC por sucursal (`branchId`).  
**Política de Serialización Monetaria:** Todos los importes y saldos monetarios se serializan como cadenas de texto (`string`) con 2 decimales fijos (ej. `"10500.00"` o `"$10,500.00"`) para blindar el frontend contra imprecisiones de coma flotante IEEE 754.

---

## 1. Principios de Integración con el Frontend

1. **Llamada Única Consolidada (Single Round-Trip):**
   La vista principal del Dashboard realiza una sola petición HTTP `GET /api/v1/dashboard/overview` recibiendo todas las secciones ensambladas atómicamente bajo una transacción `REPEATABLE READ`.
2. **Reactividad Dinámica ante Cambio de Filtros:**
   Al cambiar el período (ej. de `MONTH` a `TODAY` o a un rango `CUSTOM`), el frontend emite la nueva petición. Las cabeceras `Cache-Control: private, no-store` y `Pragma: no-cache` garantizan que no existan lecturas cacheadas obsoletas ni contaminación entre períodos.
3. **Manejo Estricto de Ceros Estructurales (Empty States):**
   Si la ventana no tiene actividad comercial, el payload retorna ceros canónicos (`0`, `"0.00"`, `[]`). Queda terminantemente prohibido inventar o mockear cifras.
4. **Certificación Zero-PII:**
   Ningún componente expone nombres, correos o teléfonos de clientes. Toda la analítica es puramente cuantitativa y estadística.

---

## 2. Matriz de Mapeo de Campos (JSON Backend ➔ Vistas/Componentes Frontend)

### 2.1. Encabezado, Selector de Filtro y Corte Temporal

| Propiedad JSON | Tipo | Descripción Backend | Componente / Elemento Frontend | Formato / Transformación Visual |
| :--- | :--- | :--- | :--- | :--- |
| `asOf` | `string (ISO 8601)` | Timestamp exacto de corte de la fotografía de datos | `Badge` de "Actualizado a las" en header | `Intl.DateTimeFormat` local (ej. "15/10/2026 12:00") |
| `period.startDate` | `string (ISO 8601)` | Inicio UTC inclusivo de la ventana seleccionada | Subtítulo / Rango del selector de fechas | `YYYY-MM-DD` |
| `period.endDate` | `string (ISO 8601)` | Fin UTC exclusivo de la ventana seleccionada | Subtítulo / Rango del selector de fechas | `YYYY-MM-DD` |
| `period.granularity` | `string (enum)` | Frecuencia de agrupamiento (`HOUR`, `DAY`, `WEEK`, `MONTH`) | Selector de granularidad de gráfico temporal | Botones segmentados (`Horas`, `Días`, `Semanas`) |
| `period.timezone` | `string` | Zona horaria canónica IANA (`America/El_Salvador`) | Tooltip informativo de zona horaria | "Zona: America/El_Salvador" |
| `comparison.mode` | `string (enum)` | Modo comparativo aplicado (`PREVIOUS_PERIOD`, `LIKE_FOR_LIKE`, `NONE`) | Selector de comparativa | Switch / Select de tipo de comparación |
| `comparison.label` | `string` | Etiqueta larga descriptiva de la comparativa | Leyenda de variación en tarjetas KPI | "vs. mes anterior (01 Sep - 30 Sep)" |
| `comparison.shortLabel` | `string` | Etiqueta corta para tarjetas | Subtítulo de tarjeta KPI | "vs. período anterior" |
| `comparison.isAvailable`| `boolean` | Flag indicando si el período anterior es computable | Render condicional de badge de variación | Si es `false`, renderiza badge neutro o `--` |

---

### 2.2. Tarjetas de Resumen Financiero (`summary`)

| Propiedad JSON | Tipo | Descripción Backend | Componente Frontend | Ejemplo Visual |
| :--- | :--- | :--- | :--- | :--- |
| `summary.totalRevenue.currentValue` | `number` | Ingreso neto total del período consultado | `Card` Ingresos Totales (Valor Principal) | `$10,000.00` |
| `summary.totalRevenue.formattedChange` | `string` | Variación porcentual formateada | `Badge` de tendencia en Card Ingresos | `+15.20%` |
| `summary.totalRevenue.trend` | `string` | Dirección analítica (`UP`, `DOWN`, `FLAT`, `UNKNOWN`) | Icono de flecha y color del badge | Verde (`UP`), Rojo (`DOWN`), Gris (`FLAT`) |
| `summary.totalRevenue.absoluteChange` | `number` | Cambio monetario absoluto vs comparativa | Tooltip de variación en Card | `+$1,320.00 USD` |
| `summary.totalSalesCount.currentValue` | `number` | Total de órdenes de venta concretadas | `Card` Total de Ventas (Valor Principal) | `100 órdenes` |
| `summary.totalSalesCount.formattedChange` | `string` | Variación porcentual de órdenes | `Badge` de tendencia en Card Ventas | `+25.00%` |
| `summary.totalSalesCount.trend` | `string` | Tendencia de volumen (`UP`, `DOWN`, `FLAT`) | Icono y color en Card Ventas | Verde / Rojo / Neutro |
| `summary.ticketAverage.currentValue` | `number` | Ticket promedio de venta del período | `Card` Ticket Promedio | `$100.00` |
| `summary.ticketAverage.formattedChange` | `string` | Variación porcentual de ticket | `Badge` en Card Ticket Promedio | `0.00%` |
| `summary.grossProfit.isAvailable` | `boolean` | Disponibilidad del costo histórico | Card Margen Bruto | Si es `false`, oculta o muestra "Próximamente" |
| `summary.grossProfit.reason` | `string` | Causa de no disponibilidad | Tooltip en Card Margen Bruto | "Snapshot de costo histórico no disponible" |

---

### 2.3. Serie Temporal de Ventas (`salesOverTime[]`)

| Propiedad JSON | Tipo | Descripción Backend | Componente Frontend | Uso / Visualización |
| :--- | :--- | :--- | :--- | :--- |
| `salesOverTime[].bucket` | `string` | Identificador del bucket temporal (ej. "Semana 1") | Eje X (`xAxis`) de `Recharts` o `Chart.js` | Etiqueta del bucket |
| `salesOverTime[].startDate` | `string (ISO)` | Inicio UTC del intervalo | Tooltip interactivo del gráfico | "Desde: 01/10/2026" |
| `salesOverTime[].endDate` | `string (ISO)` | Fin UTC del intervalo | Tooltip interactivo del gráfico | "Hasta: 07/10/2026" |
| `salesOverTime[].revenue` | `number` | Ingreso neto acumulado del bucket | Eje Y izquierdo (Barra o Área) | Altura de la barra / punto de área |
| `salesOverTime[].formattedRevenue` | `string` | Ingreso formateado con símbolo de moneda | Tooltip / DataLabel en el gráfico | `$4,000.00` |
| `salesOverTime[].salesCount` | `number` | Cantidad de ventas en el bucket | Eje Y derecho (Línea de tendencia de órdenes) | Punto de línea secundaria |
| `salesOverTime[].formattedAverageTicket` | `string` | Ticket promedio del bucket | Tooltip extendido del gráfico | `Ticket Promedio: $100.00` |

---

### 2.4. Semáforo de Inventario en Tiempo Real US-53 (`inventory`)

| Propiedad JSON | Tipo | Descripción Backend | Componente Frontend | Uso / Visualización |
| :--- | :--- | :--- | :--- | :--- |
| `inventory.snapshotAsOf` | `string (ISO)` | Timestamp del inventario físico en vivo | Subtítulo del widget de Inventario | "Stock físico en vivo al corte: 15/10/2026 12:00" |
| `inventory.greenStockCount` | `number` | Conteo de productos óptimos (> 30 disp.) | Contador verde (Badge Verde / Saludable) | `50 productos` |
| `inventory.yellowStockCount`| `number` | Conteo de alerta preventiva (11 a 30 disp.) | Contador amarillo (Badge Amarillo / Alerta) | `20 productos` |
| `inventory.redStockCount` | `number` | Conteo de existencias críticas (<= 10 disp.) | Contador rojo (Badge Rojo / Crítico) | `5 productos` |
| `inventory.totalValuation` | `number` | Valuación contable total al costo de reposición | Métrica destacada del widget | `Valuación Total: $35,000.00` |
| `inventory.pagination.page` | `number` | Página actual del listado | Componente de Paginación (`Pagination`) | Página activa |
| `inventory.pagination.pageSize` | `number` | Tamaño de página de ítems | Selector de tamaño de página | `20 por página` |
| `inventory.pagination.total` | `number` | Total de productos en inventario | Indicador de totales | "Mostrando 1-20 de 75 productos" |
| `inventory.items[].sku` | `string` | SKU del producto | Columna 1 de la tabla de inventario | `SKU-001` |
| `inventory.items[].name` | `string` | Nombre comercial del producto | Columna 2 de la tabla de inventario | `Taladro Percutor 1/2"` |
| `inventory.items[].available` | `number` | Unidades disponibles (`onHand - reserved`) | Columna 3 (Stock Vendible) | `40 disp.` |
| `inventory.items[].status` | `string` | Estado (`HEALTHY`, `WARNING`, `CRITICAL`) | Chip o Tag de estado con color | Tag Verde, Amarillo o Rojo |
| `inventory.items[].appliedThreshold` | `string` | Regla aplicada | Tooltip en el Tag de estado | "Stock Óptimo (> 30 unidades disponibles)" |

---

### 2.5. Ranking de Productos Más Vendidos (`topProducts[]`)

| Propiedad JSON | Tipo | Descripción Backend | Componente Frontend | Uso / Visualización |
| :--- | :--- | :--- | :--- | :--- |
| `topProducts[].productId` | `string (UUID)` | ID del producto padre consolidado | Clave única de fila (`key`) y enlace a detalle | `key={item.productId}` |
| `topProducts[].name` | `string` | Nombre comercial consolidado | Título del producto en ranking | "Taladro Percutor 1/2\"" |
| `topProducts[].sku` | `string` | SKU representativo de la variante base | Subtexto del producto | `SKU-001` |
| `topProducts[].netQuantity` | `number` | Cantidad neta vendida (`ventas - devoluciones`) | Columna "Unidades Vendidas" | `30 unidades` |
| `topProducts[].revenueGenerated` | `number` | Ingreso neto generado | Columna "Ingresos Generados" | `$3,000.00` |
| `topProducts[].currentStock` | `number` | Existencias vivas actuales en almacén | Columna "Stock Actual" (0 si dado de baja) | `40 en bodega` |

---

### 2.6. Retención y Fidelización de Clientes US-52 (`customerRetention`)

| Propiedad JSON | Tipo | Descripción Backend | Componente Frontend | Uso / Visualización |
| :--- | :--- | :--- | :--- | :--- |
| `customerRetention.totalActiveCustomers` | `number` | Clientes registrados únicos activos | Total del gráfico de cohorte | `100 clientes identificados` |
| `customerRetention.oneTimeBuyers` | `number` | Clientes con exactamente 1 compra acumulada | Segmento 1 de gráfico Donut / Pie | `60 clientes (Compra Única)` |
| `customerRetention.recurrentBuyers` | `number` | Clientes con 2+ compras vitalicias | Segmento 2 de gráfico Donut / Pie | `40 clientes (Recurrentes)` |
| `customerRetention.repeatCustomerRate` | `number` | Tasa porcentual de fidelización | Métrica central en gráfico Donut | `40.00% tasa de recurrencia` |

---

### 2.7. Distribución por Canal de Venta (`salesChannels`)

| Propiedad JSON | Tipo | Descripción Backend | Componente Frontend | Uso / Visualización |
| :--- | :--- | :--- | :--- | :--- |
| `salesChannels.online.revenue` | `number` | Ingreso neto por eCommerce / App | Segmento Canal Online (Gráfico de Canales) | `$7,000.00` |
| `salesChannels.online.percentageOfTotal` | `number` | Participación porcentual Online | Leyenda de porcentaje Online | `70.0%` |
| `salesChannels.online.salesCount` | `number` | Cantidad de órdenes Online | Tooltip de órdenes Online | `70 órdenes` |
| `salesChannels.pos.revenue` | `number` | Ingreso neto en sucursales físicas POS | Segmento Canal Físico / Mostrador | `$3,000.00` |
| `salesChannels.pos.percentageOfTotal` | `number` | Participación porcentual POS | Leyenda de porcentaje POS | `30.0%` |
| `salesChannels.pos.salesCount` | `number` | Cantidad de órdenes POS | Tooltip de órdenes POS | `30 órdenes` |
| `salesChannels.unknown.revenue` | `number` | Ventas no trazadas a canal canónico | Segmento Alerta Canal Desconocido | `$0.00 (0.0%)` |

---

### 2.8. Trazabilidad y Calidad de Datos (`dataQuality`)

| Propiedad JSON | Tipo | Descripción Backend | Componente Frontend | Uso / Visualización |
| :--- | :--- | :--- | :--- | :--- |
| `dataQuality.dataCompletenessScore` | `number` | Puntuación de completitud del período (0 - 100) | `Progress Bar` o Indicador de Calidad | `100% Calidad de Datos Óptima` |
| `dataQuality.zeroPiiCertified` | `boolean` | Certificación de exclusión de PII | Sello de privacidad / Compliance | Badge "Zero-PII Compliance ✓" |
| `dataQuality.warnings[]` | `string[]` | Advertencias de calidad, anonimato o cuadre | Lista de alertas expandible en footer | Renderiza `Alert` si hay elementos |
| `dataQuality.guestOrdersCount` | `number` | Total de ventas como invitado | Indicador de órdenes anónimas | `10 compras como invitado` |
| `dataQuality.unidentifiedSalesPercentage` | `number` | Porcentaje de ingreso no identificado | Subtexto de ventas de mostrador | `4.76% de ingresos anónimos` |

---

## 3. Ejemplo de Payload JSON Consolidado

```json
{
  "asOf": "2026-10-15T12:00:00.000Z",
  "period": {
    "startDate": "2026-10-01T06:00:00.000Z",
    "endDate": "2026-11-01T06:00:00.000Z",
    "granularity": "WEEK",
    "timezone": "America/El_Salvador"
  },
  "comparison": {
    "mode": "PREVIOUS_PERIOD",
    "type": "PREVIOUS_PERIOD",
    "startDate": "2026-09-01T06:00:00.000Z",
    "endDate": "2026-10-01T06:00:00.000Z",
    "formattedStartDate": "2026-09-01",
    "formattedEndDate": "2026-09-30",
    "label": "vs. mes anterior (01 Sep - 30 Sep)",
    "shortLabel": "vs. período anterior",
    "isAvailable": true
  },
  "summary": {
    "totalRevenue": {
      "currentValue": 10000,
      "previousValue": 8000,
      "absoluteChange": 2000,
      "changePercentage": 25,
      "formattedChange": "+25.00%",
      "trend": "UP",
      "isAvailable": true
    },
    "totalSalesCount": {
      "currentValue": 100,
      "previousValue": 80,
      "absoluteChange": 20,
      "changePercentage": 25,
      "formattedChange": "+25.00%",
      "trend": "UP",
      "isAvailable": true
    },
    "grossProfit": {
      "currentValue": null,
      "previousValue": null,
      "changePercentage": null,
      "trend": "UNKNOWN",
      "isAvailable": false,
      "reason": "HISTORICAL_COST_SNAPSHOT_UNAVAILABLE"
    },
    "ticketAverage": {
      "currentValue": 100,
      "previousValue": 100,
      "changePercentage": 0,
      "trend": "FLAT",
      "isAvailable": true
    }
  },
  "ticketAverage": {
    "currentValue": 100,
    "previousValue": 100,
    "changePercentage": 0,
    "trend": "FLAT",
    "isAvailable": true
  },
  "salesOverTime": [
    {
      "bucket": "Semana 1",
      "startDate": "2026-10-01T06:00:00.000Z",
      "endDate": "2026-10-08T06:00:00.000Z",
      "revenue": 4000,
      "salesCount": 40,
      "formattedRevenue": "$4000.00",
      "formattedAverageTicket": "$100.00"
    },
    {
      "bucket": "Semana 2",
      "startDate": "2026-10-08T06:00:00.000Z",
      "endDate": "2026-10-15T06:00:00.000Z",
      "revenue": 6000,
      "salesCount": 60,
      "formattedRevenue": "$6000.00",
      "formattedAverageTicket": "$100.00"
    }
  ],
  "inventory": {
    "snapshotAsOf": "2026-10-15T12:00:00.000Z",
    "greenStockCount": 50,
    "yellowStockCount": 20,
    "redStockCount": 5,
    "totalValuation": 35000,
    "thresholds": {
      "greenMin": 31,
      "yellowMin": 11,
      "yellowMax": 30,
      "redMax": 10
    },
    "pagination": {
      "total": 75,
      "page": 1,
      "pageSize": 20,
      "totalPages": 4
    },
    "items": [
      {
        "productId": "prod-1",
        "sku": "SKU-001",
        "name": "Taladro Percutor 1/2\"",
        "branchId": "b1",
        "onHand": 45,
        "reserved": 5,
        "available": 40,
        "status": "HEALTHY",
        "appliedThreshold": "Stock Óptimo (> 30 unidades disponibles)"
      }
    ]
  },
  "topProducts": [
    {
      "productId": "p1",
      "name": "Taladro Percutor 1/2\"",
      "sku": "SKU-001",
      "netQuantity": 30,
      "revenueGenerated": 3000,
      "currentStock": 40
    }
  ],
  "customerRetention": {
    "oneTimeBuyers": 60,
    "recurrentBuyers": 40,
    "repeatCustomerRate": 40,
    "totalActiveCustomers": 100
  },
  "salesChannels": {
    "online": {
      "revenue": 7000,
      "salesCount": 70,
      "percentageOfTotal": 70
    },
    "pos": {
      "revenue": 3000,
      "salesCount": 30,
      "percentageOfTotal": 30
    },
    "unknown": {
      "revenue": 0,
      "salesCount": 0,
      "percentageOfTotal": 0
    }
  },
  "dataQuality": {
    "hasMissingCostSnapshots": true,
    "missingCostPercentage": 0,
    "unclassifiedOrdersCount": 0,
    "unknownChannelOrdersCount": 0,
    "unknownChannelRevenue": 0,
    "unknownChannelPercentage": 0,
    "guestOrdersCount": 10,
    "registeredOrdersCount": 100,
    "unidentifiedRevenue": 500,
    "unidentifiedSalesPercentage": 4.76,
    "warnings": [],
    "dataCompletenessScore": 100,
    "zeroPiiCertified": true
  }
}
```
