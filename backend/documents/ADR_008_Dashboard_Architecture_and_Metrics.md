# REGISTRO DE DECISIÓN DE ARQUITECTURA (ADR)
## ADR 008: Arquitectura del Dashboard, Mapeo de Métricas y Puntos Bloqueantes de Dominio

**Estado:** APROBADO CON CONDICIONES TÉCNICAS  
**Fecha:** 12 de Octubre de 2026  
**Decisores:** Senior NestJS Lead Developer, Principal Analytics Engineer, Software Architect  
**Módulo Afectado:** `backend/src/module/dashboard`  
**Documento ID:** `backend/documents/ADR_008_Dashboard_Architecture_and_Metrics.md`  

---

## 1. Contexto y Problemática

El negocio requiere implementar un módulo analítico para el panel de administración (`erp-admin`), dando cobertura a las Historias de Usuario:
- **US-51:** Tarjetas de métricas consolidadas (Ingresos Totales, Cantidad de Ventas, Ticket Promedio).
- **US-52:** Visualización temporal de ventas con comparaciones periódicas y segmentación de retención de clientes.
- **US-53:** Supervisión de existencias mediante semáforo de inventario bajo y valuación de stock.

Tras realizar la auditoría técnica exhaustiva del código fuente y el esquema PostgreSQL, se detectaron brechas estructurales de datos:
1. **Ausencia de Costo Histórico en Ventas:** La tabla `order_items` no congela el costo unitario de adquisición (`unit_cost_snapshot`) al momento de cerrar la venta.
2. **Inexistencia del Módulo POS en el Backend:** En la base de datos no existe registro de turnos de caja, arqueos ni discriminación de canal (`channel`) en la cabecera del pedido.
3. **Inventario Centralizado Único:** Las tablas `inventories` e `inventory_details` no poseen `branch_id`, imposibilitando la segregación de existencias por tienda física.
4. **Ausencia de Campos de Impuestos:** `orders` y `order_items` no desglosan IVA (13%).

---

## 2. Decisiones Arquitectónicas Adoptadas

### D-08.1: Creación del `DashboardModule` Desacoplado
Se implementa un módulo NestJS independiente (`src/module/dashboard`) con separación estricta de responsabilidades:
- **`DashboardController`:** Expone 7 endpoints RESTful bajo `/api/v1/dashboard/*` protegidos por `JwtAuthGuard` y `PermissionsGuard` con el permiso `dashboard:read`.
- **`DashboardService`:** Orquesta la lógica analítica, el cálculo de variaciones porcentuales seguras y la construcción del payload `camelCase`.
- **`PeriodService`:** Servicio utilitario para cálculo de rangos UTC, timezone `America/El_Salvador` y desplazamiento equivalente **Like-for-Like**.
- **`DashboardRepository`:** Proveedor de solo lectura optimizado con consultas SQL agregadas para evitar sobrecarga en memoria.

### D-08.2: Tratamiento del Ticket Promedio y División por Cero
En períodos donde no existan ventas concretadas (`salesCount == 0`), la API **retorna estrictamente `null`** en `ticketAverage.currentValue` con `reason: "NO_SALES_IN_PERIOD"`. Queda prohibido devolver `$0.00` o arrojar errores HTTP 500.

### D-08.3: Congelamiento Preventivo del Margen Bruto
Dado que no existe `unit_cost_snapshot` en los ítems de órdenes pasadas, la métrica de Margen Bruto (`grossProfit`) se congela devolviendo `null` con código `HISTORICAL_COST_SNAPSHOT_UNAVAILABLE`. Queda prohibido asumir costo cero ($0.00).

### D-08.4: Taxonomía de Canales Estricta y Antimanipulación
Se implementa el enum `SalesChannel` con los valores `POS`, `ONLINE` y `UNKNOWN`. Todas las ventas existentes en base de datos se reportan fielmente; aquellas que carezcan de canal comprobable se clasifican como `UNKNOWN` sin forzarlas artificialmente a `ONLINE`.

---

## 3. Lista de Puntos Bloqueantes de Desarrollo

Las siguientes métricas y funcionalidades **deben permanecer congeladas o en modo condicional** hasta que se implementen las migraciones y decisiones de negocio correspondientes:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        MATRIZ DE BLOQUEANTES DE DESARROLLO                             │
├────┬─────────────────────────────┬────────────────────────────────┬────────────────────┤
│ #  │ Métrica o Funcionalidad     │ Causa Técnica del Bloqueo      │ Condición de Des-  │
│    │                             │                                │ bloqueo            │
├────┼─────────────────────────────┼────────────────────────────────┼────────────────────┤
│ B1 │ Margen Bruto & Utilidad ($) │ order_items carece de          │ Ejecutar Migración │
│    │                             │ unit_cost_snapshot.            │ D-02 en BD.        │
├────┼─────────────────────────────┼────────────────────────────────┼────────────────────┤
│ B2 │ Ventas por Canal POS        │ Módulo POS ausente en backend; │ Implementar        │
│    │                             │ orders carece de channel.      │ PosModule y D-03.  │
├────┼─────────────────────────────┼────────────────────────────────┼────────────────────┤
│ B3 │ Ventas por Sucursal Física  │ orders.delivery_method =       │ Migración de       │
│    │ (para envíos a domicilio)   │ HOME_DELIVERY no tiene         │ branch_id en       │
│    │                             │ branch_id asignado.            │ orders.            │
├────┼─────────────────────────────┼────────────────────────────────┼────────────────────┤
│ B4 │ Desglose de Débito Fiscal   │ orders carece de tax_amount    │ Criterio contable  │
│    │ IVA (13% El Salvador)       │ y net_amount desglosado.       │ oficial y D-04.    │
└────┴─────────────────────────────┴────────────────────────────────┴────────────────────┘
```

---

## 4. Consecuencias del Diseño

### Consecuencias Positivas:
1. **Integridad Contable:** La API no inventa datos ni proyecta márgenes falsos del 100%.
2. **Resiliencia Temporal:** El algoritmo Like-for-Like elimina caídas falsas en comparaciones de meses en curso.
3. **Escalabilidad y Lectura Rápida:** `DashboardRepository` utiliza agregaciones nativas en base de datos (`SUM`, `COUNT`), protegiendo el consumo de RAM del servidor Node.js.
4. **Contrato Fuerte OpenAPI:** Documentación interactiva completa expuesta en Swagger `/api/v1/docs`.

### Consecuencias Negativas / Limitaciones Temporales:
1. La tarjeta de Margen Bruto del dashboard mostrará un estado de "Costo histórico pendiente" hasta que se aplique la migración D-02 en base de datos.
2. La gráfica de canales mostrará 100% de ventas en canal `ONLINE` hasta la puesta en marcha del motor transaccional del POS físico.

---

## 5. Hoja Formal de Visto Bueno y Firmas

```
═══════════════════════════════════════════════════════════════════════════════
                 APROBACIÓN DE REGISTRO DE DECISIÓN (ADR 008)
═══════════════════════════════════════════════════════════════════════════════

Estatus de Aprobación:
[ ] APROBADO SIN MODIFICACIONES
[X] APROBADO CON BLOQUEANTES DOCUMENTADOS (B1 a B4)
[ ] RECHAZADO / REQUIERE REVISIÓN

Firmas de Autorización:

________________________________________          ________________________________________
Senior NestJS Lead Developer                      Backend Lead / Tech Lead
Fecha: 12 de Octubre de 2026                      Fecha: ____ / ____ / ________


Resolución del Backend Lead sobre Bloqueantes:
[ ] Autorizo crear migración D-02 para unit_cost_snapshot en order_items.
[ ] Autorizo crear migración D-03 para channel y branch_id en orders.
[ ] Mantener Margen Bruto en null temporalmente hasta la Fase de Facturación.

Comentarios Finales:
_______________________________________________________________________________
_______________________________________________________________________________
═══════════════════════════════════════════════════════════════════════════════
```
