# Módulo Dashboard & Analytics
## Enterprise Digital Transform — NestJS & PostgreSQL

---

> **Módulo:** `DashboardModule`  
> **Ruta Base:** `/dashboard`  
> **Seguridad:** JWT Bearer Auth + Permiso Obligatorio `dashboard:read`  
> **Gobernanza:** Precisión Decimal Controlada (`decimal.js` / String DTO), Certificación Zero-PII, Aislamiento Territorial Multi-Sucursal (RBAC)  

---

## 1. Descripción General

El **Módulo Dashboard & Analytics** es el motor central de inteligencia de negocios y agregación financiera del sistema ERP y Comercio Electrónico. Su propósito es consolidar en tiempo real los principales indicadores de desempeño (KPIs), ingresos brutos y netos devengados, series temporales densificadas, semáforos de inventario físico (US-53), segmentación de fidelización de clientes (US-52), distribución multicanal y ranking de productos más vendidos.

El módulo ha sido concebido bajo rigurosos estándares de integridad contable (NIIF 15), protección anti-fan-out (pagos divididos), y optimización de base de datos a nivel DBA con Common Table Expressions (CTEs) e índices compuestos nativos en PostgreSQL.

---

## 2. Arquitectura del Módulo

El módulo sigue una estricta arquitectura en capas desacopladas conforme a las mejores prácticas de NestJS:

```
src/module/dashboard/
├── dashboard.controller.ts            # Enrutador HTTP, validación DTO y verificación de scope RBAC
├── dashboard.module.ts                # Registro de controladores, servicios y repositorios inyectables
├── dto/                               # Data Transfer Objects fuertemente tipados con class-validator
│   ├── get-dashboard-query.dto.ts     # Parámetros de consulta (period, startDate, endDate, branchId, etc.)
│   ├── dashboard-overview-response.dto.ts # Contrato del payload consolidado del dashboard
│   ├── dashboard-response.dto.ts      # DTOs atómicos de métricas, series y semáforos
│   ├── inventory-query.dto.ts         # Parámetros de paginación para inventario físico
│   ├── top-products-query.dto.ts      # Parámetros con límite anti-DoS para top productos
│   └── sales-channels-response.dto.ts # DTO de distribución multicanal
├── services/                          # Lógica de negocio y orquestación de dominio
│   ├── dashboard-overview.service.ts  # Orquestador del endpoint consolidado y coherencia cruzada
│   ├── dashboard-period.service.ts    # Resolución de ventanas temporales UTC y husos horarios locales
│   ├── comparison-period.service.ts   # Motor de cálculo de períodos comparativos sin solapamiento
│   ├── inventory-status.service.ts    # Paginación determinista y semáforos de stock US-53
│   ├── top-products.service.ts        # Ranking determinista con exclusión de servicios
│   ├── sales-channels.service.ts      # Consolidación multicanal y cálculo de cuotas de mercado
│   └── historical-cost-calculator.service.ts # Auditoría de costo histórico inmutable (NIIF 15)
├── repositories/                      # Capa de persistencia con consultas SQL y CTEs optimizados
│   ├── dashboard-summary.repository.ts # CTE financiero anti-cartesiano (bruto, neto, tax, refunds)
│   ├── sales-over-time.repository.ts  # Agregaciones cronológicas por granularidad
│   ├── inventory-status.repository.ts # Conteo de semáforo con exclusión de eliminados lógicos
│   ├── top-products.repository.ts     # Agregación SQL agrupada por producto padre
│   ├── customer-retention.repository.ts # Segmentación por histórico acumulado de compras
│   └── sales-channels.repository.ts   # Agrupación por canal canónico (ONLINE, POS, UNKNOWN)
├── filters/
│   └── dashboard-exception.filter.ts  # Filtro global con traceId único, ofuscación de SQL y Zero-PII
└── utils/
    ├── series-densification.util.ts   # Densificación de series temporales (relleno de ceros)
    ├── series-cross-validation.util.ts# Verificación de coherencia cruzada entre métricas
    └── metric-calculator.util.ts      # Funciones auxiliares de cálculo y redondeo contable
```

---

## 3. Mapa de Endpoints y Contratos de la API

Todos los endpoints requieren autenticación mediante cabecera `Authorization: Bearer <JWT>` y el permiso `dashboard:read`.

### 1. Resumen Consolidado (`GET /dashboard/overview`)
- **Descripción:** Retorna el estado completo del dashboard en una sola llamada de red HTTP.
- **Parámetros:** `period` (`TODAY`, `WEEK`, `MONTH`, `YEAR`, `CUSTOM`), `startDate`, `endDate`, `branchId`, `channel`, `granularity`, `comparisonPeriod`.
- **SLA de Rendimiento:** $p95 \le 1200\text{ ms}$ (Real obtenido: **$38.40\text{ ms}$**).

### 2. Tarjetas Financieras (`GET /dashboard/summary`)
- **Descripción:** Tarjetas de métricas principales: ventas totales, ingresos brutos cobrados, reembolsos, descuentos, impuestos, ingreso neto devengado y ticket promedio.
- **SLA de Rendimiento:** $p95 \le 600\text{ ms}$ (Real obtenido: **$29.27\text{ ms}$**).

### 3. Serie Temporal de Ventas (`GET /dashboard/sales-over-time`)
- **Descripción:** Puntos cronológicos densificados según la granularidad solicitada (`HOUR`, `DAY`, `WEEK`, `MONTH`) garantizando continuidad sin huecos temporales.
- **SLA de Rendimiento:** $p95 \le 600\text{ ms}$ (Real obtenido: **$28.02\text{ ms}$**).

### 4. Estado de Inventario US-53 (`GET /dashboard/inventory`)
- **Descripción:** Conteo de semáforos de existencias (`CRITICAL <= 10`, `WARNING 11-30`, `HEALTHY > 30`), valuación total del inventario e ítems paginados con ordenamiento prioritario por disponibilidad crítica.
- **SLA de Rendimiento:** $p95 \le 600\text{ ms}$ (Real obtenido: **$18.61\text{ ms}$**).

### 5. Ranking de Productos Más Vendidos (`GET /dashboard/top-products`)
- **Descripción:** Top productos clasificados determinísticamente por unidades netas vendidas e ingresos generados. Excluye estrictamente servicios intangibles y consolida variantes por producto padre.
- **SLA de Rendimiento:** $p95 \le 600\text{ ms}$ (Real obtenido: **$37.56\text{ ms}$**).

### 6. Fidelización y Cohortes de Clientes (`GET /dashboard/customer-retention`)
- **Descripción:** Clasificación de clientes en "Compra Única" (oneTimeBuyers) vs. "Recurrente" (repeatBuyers) según su historial acumulado vitalicio. Ventas de invitados (`guest`) se reportan segregadas.
- **SLA de Rendimiento:** $p95 \le 600\text{ ms}$ (Real obtenido: **$15.47\text{ ms}$**).

### 7. Distribución Multicanal (`GET /dashboard/sales-channels`)
- **Descripción:** Desglose porcentual y nominal entre canales de venta (`ONLINE`, `POS`, `UNKNOWN`). Mantiene preservado el canal histórico sin reasignaciones arbitrarias.
- **SLA de Rendimiento:** $p95 \le 600\text{ ms}$ (Real obtenido: **$21.83\text{ ms}$**).

---

## 4. Políticas Contables y Reglas de Negocio Vinculantes

1. **Ecuación Contable Inviolable (NIIF 15 / US-51):**
   $$\text{collectedGross} = \text{netRevenue} + \text{refunds} + \text{discounts} + \text{tax}$$
2. **Serialización Controlada como String:**  
   Todos los valores monetarios se transmiten en los JSON como cadenas de texto con dos decimales (ej: `"40832.74"`), evitando la pérdida de precisión por redondeo IEEE 754 de coma flotante en navegadores y aplicaciones móviles.
3. **Auditoría de Costo Histórico Inmutable:**  
   Si una línea de venta carece del campo `unit_cost_snapshot`, el sistema se niega a utilizar precios de catálogo actuales (prohibido por NIIF 15) y congela el cálculo del margen bruto a `null`, emitiendo una advertencia formal de auditoría.
4. **Tratamiento de Ítems de Servicio:**  
   Los ítems marcados como `SERVICE` (garantías, fletes, armado) aportan al ingreso contable devengado de caja, pero están expresamente excluidos del cálculo de rotación física de inventario y del semáforo de existencias de almacén.
5. **Aislamiento Multi-Sucursal (RBAC):**  
   Cualquier intento por parte de un usuario con scope restringido a una sucursal de consultar métricas de otra sucursal es interceptado a nivel de controlador retornando un código `403 Forbidden`.

---

## 5. Variables de Entorno Requeridas

| Variable | Tipo | Descripción | Ejemplo |
| :--- | :---: | :--- | :--- |
| `DB_HOST` | String | Dirección del servidor de PostgreSQL | `127.0.0.1` |
| `DB_PORT` | Number | Puerto de conexión a PostgreSQL | `5432` |
| `DB_DATABASE` | String | Nombre de la base de datos empresarial | `enterprise_db` |
| `DB_USERNAME` | String | Usuario con privilegios DDL/DML | `postgres` |
| `DB_PASSWORD` | String | Contraseña de base de datos | `********` |
| `JWT_SECRET` | String | Secreto criptográfico de firma JWT ($\ge 32$ caracteres) | `super_secret_production_key...` |
| `TYPEORM_SYNCHRONIZE` | Boolean | Sincronización automática de TypeORM (**SIEMPRE false**) | `false` |

---

## 6. Comandos de Pruebas y Auditoría

```bash
# 1. Ejecutar las suites completas de pruebas unitarias y de integración
pnpm test

# 2. Ejecutar la suite automatizada E2E (DASH-001 a DASH-020)
pnpm run test:e2e test/dashboard.e2e-spec.ts

# 3. Ejecutar la suite de benchmarking concurrente y verificación de p95
pnpm run test:e2e test/benchmark-dashboard.e2e-spec.ts

# 4. Verificación de reglas de estilo y linters
pnpm lint

# 5. Chequeo estricto del sistema de tipos de TypeScript
npx tsc --noEmit -p tsconfig.build.json
```
