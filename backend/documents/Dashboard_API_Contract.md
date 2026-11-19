# ESPECIFICACIÓN DEL CONTRATO DE API RESTFUL Y OPENAPI 3.0
## Módulo Analítico del Dashboard (`/api/v1/dashboard/*`)

**Rol:** API Architect & Lead Backend Engineer en NestJS / OpenAPI 3.0  
**Proyecto:** Enterprise Digital Transform — Backend Core  
**Fecha de Emisión:** 12 de Octubre de 2026  
**Documento Oficial:** `backend/documents/Dashboard_API_Contract.md`  

---

## 1. Delimitación y Catálogo de Endpoints RESTful

Todos los endpoints analíticos se exponen bajo el prefijo global del sistema [`api/v1`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/main.ts#L24) y requieren autenticación Bearer JWT con permiso administrativo `orders:read` o `dashboard:read`.

```
GET /api/v1/dashboard/
 ├── overview             -> Carga integral unificada (Todas las secciones para primer render)
 ├── summary              -> Tarjetas KPI Core (Ingresos, Ventas, Ticket Promedio, Margen)
 ├── sales-over-time      -> Gráfico de series temporales (Día / Semana / Mes)
 ├── inventory            -> Semáforo de stock (US-53 Verde/Amarillo/Rojo) y valuación
 ├── top-products         -> Ranking de los N productos con mayor facturación/unidades
 ├── customer-retention   -> Segmentación de lealtad (Únicos vs Recurrentes US-52)
 └── sales-channels       -> Desglose por canal de origen (POS / ONLINE / UNKNOWN)
```

### 1.1 Parámetros de Consulta Comunes (`QueryParams`)

Los endpoints analíticos consumen la clase base `DashboardQueryDto` con validaciones declarativas mediante `class-validator` y `class-transformer`:

| Parámetro | Tipo | Requerido | Default | Validación / Formato | Descripción |
| :--- | :---: | :---: | :---: | :--- | :--- |
| `startDate` | `string` | No | Inicio mes actual | `ISO 8601` (`YYYY-MM-DD` o UTC timestamp) | Fecha y hora de inicio de la ventana de análisis. |
| `endDate` | `string` | No | Instante actual (`now()`) | `ISO 8601` (`YYYY-MM-DD` o UTC timestamp) | Fecha y hora de corte de la ventana de análisis. |
| `branchId` | `string` | No | `null` (Nacional) | `@IsUUID()` | Filtro opcional para restringir a una sucursal específica. |
| `channel` | `string` | No | `null` (Todos) | `@IsEnum(['POS', 'ONLINE', 'UNKNOWN'])` | Filtro opcional por canal de venta. |
| `comparisonPeriod`| `string` | No | `'LIKE_FOR_LIKE'` | `@IsEnum(['PREVIOUS_PERIOD', 'LIKE_FOR_LIKE', 'NONE'])` | Modalidad de comparación para variaciones porcentuales. |
| `granularity` | `string` | No | `'WEEK'` (o `'DAY'`) | `@IsEnum(['HOUR', 'DAY', 'WEEK', 'MONTH'])` | Frecuencia de agrupamiento en series temporales. |
| `limit` | `number` | No | `5` | `@IsInt()`, `@Min(1)`, `@Max(50)` | Límite de registros para rankings (ej. top productos). |

---

### 1.2 Firmas de Endpoints y Códigos de Respuesta HTTP

| Método & Ruta | Propósito | Códigos HTTP Soportados | Permiso Requerido |
| :--- | :--- | :--- | :--- |
| **`GET /api/v1/dashboard/overview`** | Payload completo consolidado para la vista general. | `200 OK`<br>`400 Bad Request`<br>`401 Unauthorized`<br>`403 Forbidden` | `dashboard:read` |
| **`GET /api/v1/dashboard/summary`** | Tarjetas de métricas clave (Ingresos, Volumen, Ticket, Margen). | `200 OK`<br>`400 Bad Request`<br>`401 Unauthorized` | `orders:read` |
| **`GET /api/v1/dashboard/sales-over-time`** | Series de tiempo para gráficos de líneas o barras. | `200 OK`<br>`400 Bad Request`<br>`401 Unauthorized` | `orders:read` |
| **`GET /api/v1/dashboard/inventory`** | Conteo por semáforo de inventario y valuación total. | `200 OK`<br>`401 Unauthorized` | `inventory:read` |
| **`GET /api/v1/dashboard/top-products`** | Ranking de productos líderes en ventas. | `200 OK`<br>`400 Bad Request`<br>`401 Unauthorized` | `products:read` |
| **`GET /api/v1/dashboard/customer-retention`**| Métricas de clientes de compra única vs recurrentes. | `200 OK`<br>`401 Unauthorized` | `customers:read` |
| **`GET /api/v1/dashboard/sales-channels`** | Distribución de ventas por canal físico y virtual. | `200 OK`<br>`401 Unauthorized` | `orders:read` |

---

## 2. Estructura JSON Unificada (*Payload Shape* en `camelCase`)

Siguiendo el estándar definido por [`ResponseInterceptor`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/common/interceptors/response.interceptor.ts), todas las respuestas exitosas devuelven `{ success: true, statusCode: 200, data: { ... } }`.

A continuación se detalla la forma completa del objeto `data` retornado por `GET /api/v1/dashboard/overview`:

```json
{
  "success": true,
  "statusCode": 200,
  "data": {
    "asOf": "2026-10-12T21:20:00.000Z",
    "period": {
      "startDate": "2026-10-01T00:00:00.000Z",
      "endDate": "2026-10-12T21:20:00.000Z",
      "granularity": "WEEK",
      "timezone": "America/El_Salvador"
    },
    "comparison": {
      "type": "LIKE_FOR_LIKE",
      "startDate": "2026-09-01T00:00:00.000Z",
      "endDate": "2026-09-12T21:20:00.000Z",
      "isAvailable": true
    },
    "summary": {
      "totalRevenue": {
        "currentValue": 24580.50,
        "previousValue": 21300.00,
        "changePercentage": 15.40,
        "trend": "UP"
      },
      "totalSalesCount": {
        "currentValue": 312,
        "previousValue": 280,
        "changePercentage": 11.43,
        "trend": "UP"
      },
      "grossProfit": {
        "currentValue": null,
        "previousValue": null,
        "changePercentage": null,
        "trend": "UNKNOWN",
        "isAvailable": false,
        "reason": "HISTORICAL_COST_SNAPSHOT_UNAVAILABLE"
      }
    },
    "ticketAverage": {
      "currentValue": 78.78,
      "previousValue": 76.07,
      "changePercentage": 3.56,
      "trend": "UP",
      "reason": null
    },
    "salesOverTime": [
      {
        "bucket": "Semana 1",
        "startDate": "2026-10-01T00:00:00.000Z",
        "endDate": "2026-10-07T23:59:59.999Z",
        "revenue": 14200.00,
        "salesCount": 180
      },
      {
        "bucket": "Semana 2",
        "startDate": "2026-10-08T00:00:00.000Z",
        "endDate": "2026-10-12T21:20:00.000Z",
        "revenue": 10380.50,
        "salesCount": 132
      }
    ],
    "inventory": {
      "greenStockCount": 145,
      "yellowStockCount": 24,
      "redStockCount": 8,
      "totalValuation": 182450.75,
      "thresholds": {
        "greenMin": 31,
        "yellowMin": 11,
        "yellowMax": 30,
        "redMax": 10
      }
    },
    "topProducts": [
      {
        "productId": "8f3b1b9e-6479-4d6f-871d-289568b209a1",
        "productName": "Smartphone X Pro 128GB",
        "sku": "SKU-PHON-001",
        "unitsSold": 45,
        "revenueGenerated": 13455.00,
        "currentStock": 38
      },
      {
        "productId": "7e2a0a8d-5368-4c5e-760c-178457a108b0",
        "productName": "Laptop UltraSlim 16GB",
        "sku": "SKU-LAP-002",
        "unitsSold": 12,
        "revenueGenerated": 7800.00,
        "currentStock": 5
      }
    ],
    "customerRetention": {
      "oneTimeBuyers": 195,
      "recurrentBuyers": 117,
      "repeatCustomerRate": 37.50,
      "totalActiveCustomers": 312
    },
    "salesChannels": {
      "online": {
        "revenue": 24580.50,
        "salesCount": 312,
        "percentageOfTotal": 100.00
      },
      "pos": {
        "revenue": 0.00,
        "salesCount": 0,
        "percentageOfTotal": 0.00
      },
      "unknown": {
        "revenue": 0.00,
        "salesCount": 0,
        "percentageOfTotal": 0.00
      }
    },
    "dataQuality": {
      "hasMissingCostSnapshots": true,
      "unclassifiedOrdersCount": 0,
      "guestOrdersCount": 84,
      "registeredOrdersCount": 228
    }
  }
}
```

---

### 2.4 Caso de Borde Especial: Ticket Promedio con Cero Ventas

Cuando en el período no existan ventas registradas (`totalSalesCount == 0`), el objeto `ticketAverage` responde de la siguiente forma según la regla aprobada en la conciliación:

```json
{
  "ticketAverage": {
    "currentValue": null,
    "previousValue": 55.40,
    "changePercentage": null,
    "trend": "DOWN",
    "reason": "NO_SALES_IN_PERIOD"
  }
}
```

---

## 3. Mapeo de Transformación: Base de Datos (`snake_case`) ↔ DTO JSON (`camelCase`)

Para evitar colisiones de nomenclatura y asegurar la trazabilidad forense entre los modelos TypeORM y la API pública, se estipula la siguiente matriz de mapeo:

| Entidad / Tabla BD | Columna Física (`snake_case`) | Tipo en BD | Propiedad DTO (`camelCase`) | Tipo TypeScript | Regla de Transformación / Notas |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `orders` | `id` | `uuid` | `orderId` | `string` | Identificador único interno. |
| `orders` | `orderNumber` | `varchar(8)` | `orderNumber` | `string` | Identificador público mostrable al cliente. |
| `orders` | `subtotal` | `numeric(12,2)` | `subtotal` | `number` | Parseado de string decimal a `number` con 2 decimales. |
| `orders` | `discount_total` | `numeric(12,2)` | `discountTotal` | `number` | Total de descuentos aplicados a la orden. |
| `orders` | `delivery_cost` | `numeric(12,2)` | `deliveryCost` | `number` | Costo de flete / envío. |
| `orders` | `total_amount` | `numeric(12,2)` | `totalAmount` | `number` | Monto bruto facturado en la orden. |
| `orders` | `status` | `orders_status_enum`| `orderStatus` | `string` | `OrderStatus` (`NEW`, `PENDING`, `DELIVERED`, etc.). |
| `orders` | `created_at` | `timestamp` | `orderDate` | `string` | Serializado a formato ISO 8601 UTC. |
| `order_items` | `sale_price_snapshot` | `numeric(10,2)` | `catalogPrice` | `number` | Precio de lista congelado al vender. |
| `order_items` | `discount_snapshot` | `numeric(5,2)` | `discountSnapshot` | `number` | Porcentaje o monto de descuento en el ítem. |
| `order_items` | `unitPrice` | `decimal(12,2)` | `effectiveUnitPrice`| `number` | Precio unitario neto cobrado por ítem. |
| `order_items` | `quantity` | `integer` | `unitsSold` | `number` | Cantidad de unidades adquiridas. |
| `order_items` | `subtotal` | `numeric(12,2)` | `itemSubtotal` | `number` | `quantity * effectiveUnitPrice`. |
| `order_deliveries` | `branch_id` | `uuid` | `branchId` | `string \| null` | Sucursal asignada para retiro en tienda. |
| `payments` | `status` | `payments_status_enum`| `paymentStatus` | `string` | Filtro: `payments.status = 'APPROVED'`. |
| `payments` | `approved_at` | `timestamptz` | `paymentDate` | `string \| null` | Fecha contable de reconocimiento del ingreso. |
| `inventory_details`| `stock` | `integer` | `stockLevel` | `number` | Existencias actuales para semáforos US-53. |
| `inventory_details`| `unit_cost` | `numeric(10,2)` | `currentUnitCost` | `number` | Costo de reposición para valuación de inventario. |
| `customers` | `total_orders` | `integer` | `totalOrderCount` | `number` | Clasificación US-52: `=1` (Único), `>=2` (Recurrente). |
| `customers` | `total_spent` | `numeric(10,2)` | `lifetimeSpent` | `number` | Valor de vida acumulado del comprador. |

---

## 4. Definición de DTOs en NestJS (`class-validator` & `@nestjs/swagger`)

```typescript
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsEnum, IsUUID, IsDateString, IsInt, Min, Max } from 'class-validator';

export enum DashboardGranularity {
  HOUR = 'HOUR',
  DAY = 'DAY',
  WEEK = 'WEEK',
  MONTH = 'MONTH',
}

export enum ComparisonType {
  PREVIOUS_PERIOD = 'PREVIOUS_PERIOD',
  LIKE_FOR_LIKE = 'LIKE_FOR_LIKE',
  NONE = 'NONE',
}

export enum SalesChannel {
  POS = 'POS',
  ONLINE = 'ONLINE',
  UNKNOWN = 'UNKNOWN',
}

export class DashboardQueryDto {
  @ApiPropertyOptional({ example: '2026-10-01T00:00:00Z', description: 'Fecha de inicio UTC' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-10-12T23:59:59Z', description: 'Fecha de fin UTC' })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890', description: 'Filtro por UUID de sucursal' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: SalesChannel, description: 'Filtro por canal de venta' })
  @IsOptional()
  @IsEnum(SalesChannel)
  channel?: SalesChannel;

  @ApiPropertyOptional({ enum: DashboardGranularity, default: DashboardGranularity.WEEK })
  @IsOptional()
  @IsEnum(DashboardGranularity)
  granularity?: DashboardGranularity = DashboardGranularity.WEEK;

  @ApiPropertyOptional({ enum: ComparisonType, default: ComparisonType.LIKE_FOR_LIKE })
  @IsOptional()
  @IsEnum(ComparisonType)
  comparisonPeriod?: ComparisonType = ComparisonType.LIKE_FOR_LIKE;

  @ApiPropertyOptional({ example: 5, default: 5, minimum: 1, maximum: 50 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 5;
}
```

---

## 5. Dictamen del API Architect

> **CERTIFICACIÓN DE CONTRATO:**  
> Este contrato cumple estrictamente con las convenciones RESTful corporativas, la envolvente estándar [`ResponseInterceptor`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/common/interceptors/response.interceptor.ts), la nomenclatura homogénea en `camelCase` y el tipado fuerte en NestJS.  
> Los equipos de desarrollo de frontend (`erp-admin`) y backend pueden iniciar la integración sobre esta especificación inmutable.
