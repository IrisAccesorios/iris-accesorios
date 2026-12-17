# REGISTRO DE DECISIÓN DE ARQUITECTURA (ADR)
## ADR 009: Arquitectura del Canal Ecommerce y Límites de Integración para Wompi El Salvador

**Estado:** APROBADO PARA BASE ARQUITECTÓNICA (`BE-WOMPI-01`) — PENDIENTE DE CREDENCIALES Y DEFINICIONES DE NEGOCIO  
**Fecha:** 15 de Diciembre de 2026  
**Decisores:** Senior NestJS Lead Developer, Payments & Domain Architect  
**Módulos Afectados:** `backend/src/module/payments`, `backend/src/module/orders`, `backend/src/module/sales` (solo límite de aislamiento)  
**Documento ID:** `backend/documents/ADR_009_Wompi_Ecommerce_Architecture_and_Channel_Limits.md`  

---

## 1. Contexto y Problemática

Iris Accesorios requiere integrar **Wompi El Salvador** (`https://docs.wompi.sv/`) como pasarela oficial de pagos en línea para el canal Ecommerce (`BE-WOMPI-*`).

Tras la auditoría integral del código fuente del backend (`backend/src/main.ts`, `backend/src/module/orders/`, `backend/src/module/payments/` y `backend/src/module/sales/`), se identificaron las siguientes condiciones actuales que impiden conectar una pasarela real de forma segura sin antes fijar límites de arquitectura:

1. **Aprobación automática y simulación de tarjeta en checkout y pagos:**
   - `OrdersService.checkout` (`orders.service.ts`) crea pagos con `PaymentMethod.CARD` directamente en estado `PaymentStatus.APPROVED` (salvo que el cliente envíe `card.simulateSuccess === false`), consumiendo inventario físico y contabilizando métricas de `Customer` antes de cualquier confirmación bancaria.
   - `PaymentsService.processCardPayment` (`payments.service.ts`) aprueba automáticamente un pago `PENDING` cuando `dto.responseCode` es `'00'` o se omite.
2. **Acoplamiento histórico del método `CARD`:**
   - Existen órdenes históricas y suites de pruebas que utilizan `PaymentMethod.CARD`. Eliminarlo abruptamente rompería la lectura histórica; mantenerlo habilitado para nuevas compras perpetuaría pagos simulados sin pasarela.
3. **Ausencia de credenciales API en esta fase:**
   - Actualmente **no existen credenciales reales** (`WOMPI_CLIENT_ID`, `WOMPI_CLIENT_SECRET`, ni secreto HMAC de webhook). La arquitectura debe compilar, inyectarse y probarse localmente mediante puertos desacoplados y un adaptador mock determinista (`MockWompiProvider`).
4. **Riesgo de contaminación del canal POS / ERP:**
   - El módulo de ventas presenciales (`SalesModule` / `PosSalesController`) comparte el concepto nominal de tarjeta mediante `PosPaymentMethod.CARD`, que es estructuralmente distinto al pago en línea Ecommerce y no debe verse afectado.

---

## 2. Auditoría e Inventario de Canales, Rutas y Aprobaciones Automáticas

### 2.1 Prefijo Global y Canales del Backend

Según [main.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/main.ts#L27-L76), todas las rutas REST se exponen bajo el prefijo global `API_PREFIX` (por defecto `/api/v1`) y CORS habilita explícitamente las cabeceras `Authorization`, `Idempotency-Key`, `X-Cart-Token` y `X-Order-Access-Token`.

| Canal / Consumidor | Controlador | Prefijo Base | Guards Actuales |
| :--- | :--- | :--- | :--- |
| **Ecommerce** (Cliente autenticado & Invitado) | `OrdersController` | `/api/v1/orders` | `OptionalCustomerJwtAuthGuard`, `OrderStatusAuthGuard`, sin guard en `composite-status` |
| **Ecommerce** (Previsualización Checkout) | `EcommerceCheckoutController` | `/api/v1/ecommerce/checkout` | `OptionalCustomerJwtAuthGuard` |
| **Ecommerce** (Cliente autenticado) | `CustomerOrdersController` | `/api/v1/customers/me/orders` | `CustomerJwtAuthGuard` (nivel de clase) |
| **ERP / Admin** (Gestión de pedidos) | `AdminOrdersController` | `/api/v1/admin/orders` | `JwtAuthGuard`, `PermissionsGuard` |
| **ERP / Admin / Legado** (Pagos y Reembolsos) | `PaymentsController` | `/api/v1/payments` | `JwtAuthGuard`, `PermissionsGuard` / `RolesGuard` |
| **POS** (Punto de Venta físico) | `PosSalesController` | `/api/v1/pos/sales` | `JwtAuthGuard`, `PermissionsGuard` (nivel de clase) |

### 2.2 Inventario Completo de Rutas Auditadas

```
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                 INVENTARIO DE RUTAS DE ÓRDENES, PAGOS Y POS                                      │
├────────┬───────────────────────────────────────────────────┬──────────────────────────┬──────────────────────────┤
│ Método │ Ruta Completa (/api/v1/...)                       │ Canal Consumidor         │ Guards / Permisos        │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/orders/checkout                           │ Ecommerce (Auth / Guest) │ OptionalCustomerJwt +    │
│        │                                                   │                          │ Idempotency-Key (UUIDv4) │
│        │                                                   │                          │ + X-Cart-Token (Guest)   │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/orders (deprecated)                       │ Interno / Legado         │ OptionalCustomerJwt      │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ GET    │ /api/v1/orders/:orderNumber                       │ Ecommerce (Auth / Guest) │ OptionalCustomerJwt +    │
│        │                                                   │ y Staff                  │ X-Order-Access-Token     │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ PATCH  │ /api/v1/orders/:id/status                         │ ERP/Staff y Cliente      │ OrderStatusAuthGuard     │
│        │                                                   │ (solo cancelación)       │ ('jwt' | 'customer-jwt') │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/orders/:id/cancel                         │ ERP/Staff y Cliente      │ OrderStatusAuthGuard     │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ GET    │ /api/v1/orders/:id/composite-status               │ Ecommerce / Soporte      │ Sin guard explícito (*)  │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ PATCH  │ /api/v1/orders/:id/pickup-branch                  │ Ecommerce (Auth / Guest) │ OptionalCustomerJwt      │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ GET    │ /api/v1/orders/:identifier/audit-history          │ Ecommerce / Staff        │ OptionalCustomerJwt +    │
│        │                                                   │                          │ X-Order-Access-Token     │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/ecommerce/checkout/preview                │ Ecommerce (Auth / Guest) │ OptionalCustomerJwt +    │
│        │                                                   │                          │ x-cart-token             │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ GET    │ /api/v1/customers/me/orders                       │ Ecommerce (Auth)         │ CustomerJwtAuthGuard     │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ GET    │ /api/v1/customers/me/orders/:orderNumber          │ Ecommerce (Auth)         │ CustomerJwtAuthGuard     │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/customers/me/orders/:orderNumber/cancel   │ Ecommerce (Auth)         │ CustomerJwtAuthGuard     │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ GET    │ /api/v1/admin/orders                              │ ERP / Admin              │ JwtAuthGuard +           │
│        │                                                   │ (Unificado ECOMMERCE+POS)│ Permissions('orders:read')│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ GET    │ /api/v1/admin/orders/outbox/failed                │ ERP / Admin              │ JwtAuthGuard + orders:read│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/admin/orders/outbox/:id/replay            │ ERP / Admin              │ JwtAuthGuard + orders:update│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/admin/orders/outbox/replay-failed         │ ERP / Admin              │ JwtAuthGuard + orders:update│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ GET    │ /api/v1/admin/orders/:orderNumber                 │ ERP / Admin              │ JwtAuthGuard + orders:read│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ GET    │ /api/v1/admin/orders/:identifier/audit-history    │ ERP / Admin              │ JwtAuthGuard + orders:read│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ PATCH  │ /api/v1/admin/orders/:orderNumber/status          │ ERP / Admin              │ JwtAuthGuard + orders:update│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/admin/orders/:orderNumber/cancel          │ ERP / Admin              │ JwtAuthGuard + orders:update│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ PATCH  │ /api/v1/admin/orders/:orderNumber/complete-pickup │ ERP / Admin (Tienda)     │ JwtAuthGuard + orders:update│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ PATCH  │ /api/v1/admin/orders/:orderNumber/cancel-pickup   │ ERP / Admin (Tienda)     │ JwtAuthGuard + orders:update│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/payments                                  │ ERP / Interno            │ JwtAuthGuard + sales:create│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/payments/:id/process-card                 │ ERP / Simulación legado  │ JwtAuthGuard + sales:create│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/payments/:id/refund                       │ ERP / Finanzas           │ JwtAuthGuard + Roles     │
│        │                                                   │                          │ (ADMIN, SUPERADMIN)      │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ GET    │ /api/v1/payments/reconciliations/pending          │ ERP / Finanzas           │ JwtAuthGuard + Roles     │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/payments/:id/reconcile                    │ ERP / Finanzas           │ JwtAuthGuard + Roles     │
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ GET    │ /api/v1/payments/:id                              │ ERP / Admin              │ JwtAuthGuard + sales:read│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/pos/sales                                 │ POS Caja Física          │ JwtAuthGuard +           │
│        │                                                   │                          │ sales:create|pos:checkout│
├────────┼───────────────────────────────────────────────────┼──────────────────────────┼──────────────────────────┤
│ POST   │ /api/v1/pos/sales/checkout                        │ POS Caja Física          │ JwtAuthGuard +           │
│        │                                                   │                          │ sales:create|pos:checkout│
└────────┴───────────────────────────────────────────────────┴──────────────────────────┴──────────────────────────┘
```
*(\*) Hallazgo de auditoría: `GET /api/v1/orders/:id/composite-status` en [orders.controller.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/orders/orders.controller.ts#L246-L266) actualmente carece de `@UseGuards(...)`, lo cual deberá endurecerse junto con la exposición de estados de pago Wompi.*

### 2.3 Mapa de Ramas `CARD` / `PAY_AT_STORE` y Puntos de Aprobación Automática o Simulada

Se auditaron [orders.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/orders/orders.service.ts), [order-pricing.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/orders/services/order-pricing.service.ts), [order-state-transition.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/orders/services/order-state-transition.service.ts), [order-cancellation-coordinator.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/orders/services/order-cancellation-coordinator.service.ts) y [payments.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/payments.service.ts):

| Archivo y Ubicación | Rama / Símbolo | Comportamiento Actual Auditado | Impacto para Integración Wompi (`BE-WOMPI-13`) |
| :--- | :--- | :--- | :--- |
| `orders.service.ts` L1953–1966 | `checkout` (`card?.simulateSuccess === false`) | Evalúa un booleano enviado en el payload del cliente (`CheckoutCardDto.simulateSuccess`) y lanza `PAYMENT_FAILED` solo si es `false`. | **Eliminar** en nuevas compras. El resultado de pago jamás puede depender de un flag del cliente. |
| `orders.service.ts` L1968–1987 | `checkout` (`initialPaymentStatus`) | Para `PaymentMethod.CARD`, crea el registro `Payment` directamente con `status: PaymentStatus.APPROVED`, `approvedAt: new Date()`, `responseCode: '200'`. | **Aprobación automática crítica.** Con `WOMPI`, el pago debe nacer en `PaymentStatus.PENDING` hasta confirmación por webhook/consulta a Wompi. |
| `orders.service.ts` L1804–1889 | `checkout` (Inventario `PAY_AT_STORE` vs `else` / `CARD`) | Si es `PAY_AT_STORE`, crea `InventoryReservation` (`ACTIVE`, 72h). En el `else` (`CARD`), **descuenta físicamente `inventoryDetail.stock`**, sincroniza producto y registra `InventoryMovement` (`OUT`, `ECOMMERCE`) dentro del checkout. | **Consumo anticipado de stock.** Para `WOMPI`, no debe descontarse stock definitivo antes de confirmar el pago bancario (se requiere reserva temporal o consumo atómico en finalización). |
| `orders.service.ts` L2020–2036 | `checkout` (`customerMetricsCountedAt`) | Incrementa inmediatamente `Customer.totalOrders`, `totalSpent` y `lastOrderAt` en el momento de crear la orden, sin esperar liquidación real. | **Métricas anticipadas.** Con `WOMPI`, las métricas de cliente solo deben contabilizarse cuando el pago alcance estado `APPROVED`. |
| `orders.service.ts` L958–966, L2988–2996; `order-pricing.service.ts` L123–131 | `checkout` / `checkoutPreview` (`PAY_AT_STORE` + `HOME_DELIVERY`) | Bloquea `PAY_AT_STORE` cuando `deliveryType === DeliveryType.HOME_DELIVERY` (`INVALID_PAYMENT_COMBINATION`). | **Conservar** y delegar a `EcommercePaymentMethodPolicy`, añadiendo el interruptor de autorización de Iris. |
| `orders.service.ts` L1314–1319; L3668–3742 | `paymentDeadline` y `checkAndReleaseExpiredReservations` | Asigna `paymentDeadline` (+72h) solo a `PAY_AT_STORE` y cancela órdenes `PENDING` vencidas. | **Separar TTL.** No reutilizar `paymentDeadline` de 72h para expiración de enlaces Wompi; mantener `PAY_AT_STORE` separado de expiración de intentos online. |
| `orders.service.ts` L2794–2812; `order-state-transition.service.ts` L274–292 | `processOrderStateTransition` (`confirmPayment`) | En `PICKUP -> DELIVERED`, si `payment.status === PENDING` y llega `confirmPayment: true`, **auto-aprueba** `Payment` a `APPROVED` sin pasarela. | **Restringir.** Un pago `WOMPI` en `PENDING` jamás puede aprobarse manualmente vía `confirmPayment` en mostrador. |
| `orders.service.ts` L4731–4762, L4803–4990; `order-cancellation-coordinator.service.ts` L147–233 | `cancelStorePickupOrder`, `restockCardOrder`, `cancelOrder` | Bifurca compensación por `CARD` (`PHYSICAL_STOCK_RESTORE`) vs `PAY_AT_STORE` (`LOGICAL_RESERVATION_RELEASE`). Si `APPROVED`, pasa pago a `REFUND_PENDING` (con flag `simulateGateway === 'FAIL'`). | **Mantener compatibilidad** histórica para `CARD` y alinear estrategia de `WOMPI` según estado (`PENDING` vs `APPROVED`). |
| `orders.service.ts` L223–263 | `findAllForAdmin` (`mapOrderToUnifiedAdminItem` vs `mapSaleToUnifiedAdminItem`) | Lee `Payment` para Ecommerce (`CARD`/`PAY_AT_STORE`) y sintetiza `paymentStatus: 'APPROVED'` para ventas POS `DELIVERED`. | **Sin cambios al canal POS.** Solo asegurarse de mostrar `WOMPI` en Ecommerce cuando corresponda. |
| `payments.service.ts` L77–114 | `processCardPayment` (`POST /payments/:id/process-card`) | `const isApproved = dto.responseCode ? dto.responseCode === '00' : true;` — aprueba automáticamente si `responseCode` es `'00'` o se omite. | **Aprobación simulada.** Debe deprecarse/bloquearse para pagos Ecommerce en favor de la finalización verificada por Wompi. |
| `payments.service.ts` L119–193 | `requestRefund` (`simulateGateway`) | Registra `REFUND_PENDING` (o `REFUND_FAILED` si `simulateGateway === 'FAIL'`); no auto-completa `REFUNDED`. | Mantener fuera de automatización bancaria en esta fase (exclusión explícita de reembolsos automáticos). |

---

## 3. Separación de Enums y Política de Métodos de Pago por Canal

### 3.1 Separación Estricta Ecommerce vs POS

El sistema mantiene dos fronteras de dominio completamente independientes:

1. **`PosPaymentMethod`** ([pos-payment-method.enum.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/sales/enums/pos-payment-method.enum.ts)) — **Canal POS (`SalesModule`)**:
   - Valores actuales e inmutables: `CASH`, `CARD`, `TRANSFER`.
   - **Regla inviolable:** Ninguna tarea de integración Wompi debe modificar, extender, renombrar ni acoplar `PosPaymentMethod` ni los flujos de `PosSalesController` / `PosSalesService`.
2. **`PaymentMethod`** ([payment-method.enum.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/enums/payment-method.enum.ts)) — **Canal Ecommerce (`PaymentsModule` / `OrdersModule`)**:
   - **Estado actual en BD (sin migración en `BE-WOMPI-01`):** `CARD`, `PAY_AT_STORE`.
   - **Contrato objetivo post-migración (`BE-WOMPI-06`):**
     ```ts
     export enum PaymentMethod {
       WOMPI = 'WOMPI',             // Único método online activo para nuevas compras Ecommerce
       PAY_AT_STORE = 'PAY_AT_STORE', // Condicional según autorización de Iris, solo STORE_PICKUP
       CARD = 'CARD',               // Histórico de solo lectura (prohibido en nuevas compras Ecommerce)
     }
     ```
   - La validación de reglas de negocio queda encapsulada desde ya en [ecommerce-payment-method.policy.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/policies/ecommerce-payment-method.policy.ts) (`EcommercePaymentMethodPolicy`), desacoplada del enum físico hasta que se ejecute la migración de PostgreSQL en `BE-WOMPI-06`.

### 3.2 Matriz de Métodos de Pago y Modalidades de Entrega

```
┌──────────────────┬────────────┬────────────────┬──────────────────┬──────────────────┬───────────────────────────────────────────────┐
│ Canal            │ Enum       │ Valor          │ HOME_DELIVERY    │ STORE_PICKUP     │ Política de Dominio                           │
├──────────────────┼────────────┼────────────────┼──────────────────┼──────────────────┼───────────────────────────────────────────────┤
│ Ecommerce (Nuevo)│ PaymentMethod│ WOMPI        │ PERMITIDO        │ PERMITIDO        │ Único método de pago online habilitado.       │
│                  │            │                │                  │                  │ Nace PENDING; aprueba solo tras confirmación  │
│                  │            │                │                  │                  │ verificada de Wompi.                          │
├──────────────────┼────────────┼────────────────┼──────────────────┼──────────────────┼───────────────────────────────────────────────┤
│ Ecommerce (Nuevo)│ PaymentMethod│ PAY_AT_STORE │ BLOQUEADO        │ CONDICIONAL      │ Permitido únicamente si Iris lo autoriza      │
│                  │            │                │ (400 INVALID_    │ (Flag            │ (`ECOMMERCE_ALLOW_PAY_AT_STORE=true`).        │
│                  │            │                │  PAYMENT_COMBO)  │ autorizado)      │ Reserva lógica con plazo en sucursal.         │
├──────────────────┼────────────┼────────────────┼──────────────────┼──────────────────┼───────────────────────────────────────────────┤
│ Ecommerce (Legado)│PaymentMethod│ CARD         │ BLOQUEADO        │ BLOQUEADO        │ Solo lectura histórica. Rechazado en nuevas   │
│                  │            │                │ en nuevos        │ en nuevos        │ compras (`HISTORICAL_PAYMENT_METHOD_          │
│                  │            │                │ checkouts        │ checkouts        │ DEPRECATED`). Consultas y serialización no    │
│                  │            │                │                  │                  │ mutan estado ni invocan a Wompi.              │
├──────────────────┼────────────┼────────────────┼──────────────────┼──────────────────┼───────────────────────────────────────────────┤
│ POS (Tienda)     │ PosPayment │ CASH / CARD /  │ N/A              │ N/A              │ Canal presencial `IN_STORE`. Completamente    │
│                  │ Method     │ TRANSFER       │ (Canal POS)      │ (Canal POS)      │ aislado de Wompi y de `PaymentMethod`.       │
└──────────────────┴────────────┴────────────────┴──────────────────┴──────────────────┴───────────────────────────────────────────────┘
```

### 3.3 Política de Compatibilidad Histórica para `PaymentMethod.CARD`

- Toda orden existente en PostgreSQL con `payment.paymentMethod = 'CARD'` conserva su registro intacto.
- Al consultarse desde `OrdersService.findOneByOrderNumber`, `OrdersService.findAllForAdmin`, `OrdersService.findOneForAdmin`, `CustomerOrdersService` o mediante `EcommercePaymentMethodPolicy.toReadOnlyOrderPaymentView(...)`, el registro se serializa de forma inmutable con `isHistoricalReadOnly: true` y `requiresWompiSync: false`, garantizando que **no** se dispare lógica de Wompi ni se altere el estado del pago o de la orden.
- Cualquier intento de crear una **nueva** compra Ecommerce con `CARD` u otro proveedor distinto a `WOMPI` (o `PAY_AT_STORE` autorizado) es rechazado explícitamente por `EcommercePaymentMethodPolicy.assertAllowedForNewCheckout(...)`.

---

## 4. Contratos Desacoplados, Puertos y Límites Modulares

### 4.1 Contrato `WompiProvider` y Mapeo a `docs.wompi.sv`

En `backend/src/module/payments/wompi/interfaces/wompi-provider.interface.ts` se define el token `WOMPI_PROVIDER` y la interfaz `WompiProvider` con tipos agnósticos al transporte HTTP (`types/wompi.types.ts`):

| Método de `WompiProvider` | Endpoint Wompi El Salvador | Entrada de Dominio | Salida de Dominio |
| :--- | :--- | :--- | :--- |
| `createLink(input)` | `POST /EnlacePago` | `CreateWompiLinkInput` | `WompiLinkResult` (`linkId`, `urlEnlace`, `status`) |
| `getLink(linkId)` | `GET /EnlacePago/{id}` | `string` | `WompiLinkDetails` |
| `disableLink(linkId)` | `PUT /EnlacePago/{id}/desactivar` | `string` | `WompiLinkDisableResult` |
| `getTransaction(transactionId)` | `GET /TransaccionCompra/{id}` | `string` | `WompiTransactionDetails` |
| `getReceipt(transactionId)` | `GET /TransaccionCompra/{idTransaccion}/comprobante` | `string` | `WompiReceiptFile` (`Buffer` PDF) |

El adaptador `MockWompiProvider` (`providers/mock-wompi.provider.ts`) implementa `WompiProvider` de forma determinista en memoria, sin requerir variables de entorno ni secretos reales, y se encuentra registrado y exportado en `PaymentsModule` bajo el token `WOMPI_PROVIDER`. En `BE-WOMPI-04`, el cliente HTTP/OAuth real implementará exactamente `WompiProvider` y se intercambiará vía inyección de dependencias.

### 4.2 Segregación de Puertos por Responsabilidad

Para evitar un acoplamiento monolítico entre el flujo de checkout, la confirmación asíncrona y la descarga de comprobantes, se definen tres puertos independientes:

1. **`PaymentInitiationPort`** (`PAYMENT_INITIATION_PORT`, [payment-initiation.port.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/interfaces/payment-initiation.port.ts)):
   - Responsable de iniciar o reintentar un enlace de pago (`initiateOnlinePayment`, `retryOnlinePaymentLink`, `cancelActiveLink`) usando `WompiProvider`. No aprueba la orden ni consume inventario.
2. **`PaymentFinalizationPort`** (`PAYMENT_FINALIZATION_PORT`, [payment-finalization.port.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/interfaces/payment-finalization.port.ts)):
   - Responsable de la finalización atómica e idempotente (`finalizeFromGatewayNotification`, `reconcilePendingAttempt`) de `Payment` + `Order` + inventario + métricas de `Customer` + Outbox cuando Wompi confirma el estado de la transacción.
3. **`PaymentReceiptPort`** (`PAYMENT_RECEIPT_PORT`, [payment-receipt.port.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/interfaces/payment-receipt.port.ts)):
   - Responsable de recuperar el comprobante bancario desde `WompiProvider.getReceipt`, persistirlo en `NeonStorageService` y exponer descarga/metadatos.
   - **Nota técnica de Storage:** [neon-storage.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/storage/neon-storage.service.ts#L50) restringe las rutas S3 a los prefijos `^(products|invoices|content)\/`. Por ello, la persistencia de comprobantes Wompi deberá usar el espacio de nombres `invoices/wompi/...` o extender explícitamente `normalizeKey` en la tarea de comprobantes.

### 4.3 Diagrama de Dependencias Modulares (DAG sin Ciclos)

El diseño garantiza un grafo acíclico dirigido (DAG) entre `OrdersModule`, `PaymentsModule`, `InventoryModule`, `StorageModule` y `SalesModule`, sin introducir ningún `forwardRef` entre ellos:

```mermaid
flowchart LR
    subgraph Ecommerce_Orders ["OrdersModule (Checkout y Ciclo de Orden)"]
        OC["OrdersController / EcommerceCheckoutController"]
        OS["OrdersService"]
        PFImpl["Implementación futura: PaymentFinalizationPort"]
    end

    subgraph Payments_Domain ["PaymentsModule (Gateway y Puertos)"]
        PC["PaymentsController + Futuro WompiWebhookController"]
        PS["PaymentsService"]
        Policy["EcommercePaymentMethodPolicy"]
        WP["Token DI: WOMPI_PROVIDER"]
        MockWP["MockWompiProvider (BE-WOMPI-01)"]
        RealWP["HttpWompiProvider (BE-WOMPI-04)"]
        PI["Port: PaymentInitiationPort"]
        PR["Port: PaymentReceiptPort"]
        PF["Contrato: PaymentFinalizationPort"]
    end

    subgraph Shared_Infra ["Infraestructura y Dominio de Soporte"]
        INV["InventoryModule"]
        STG["StorageModule (@Global - NeonStorageService)"]
        AUTH["AuthModule"]
    end

    subgraph POS_Isolated ["SalesModule (Canal POS - Aislado)"]
        POSC["PosSalesController"]
        POSS["PosSalesService"]
        POSE["PosPaymentMethod: CASH | CARD | TRANSFER"]
    end

    OC --> OS
    OS -.->|"BE-WOMPI-13 (unidireccional)"| PI
    OS -.->|"BE-WOMPI-13 (unidireccional)"| Policy
    OS --> INV
    OS --> PFImpl
    PFImpl -.->|"implementa contrato"| PF
    PFImpl --> INV

    PI --> WP
    PR --> WP
    PR --> STG
    WP -->|"BE-WOMPI-01"| MockWP
    WP -.->|"BE-WOMPI-04"| RealWP
    Payments_Domain --> AUTH

    POSC --> POSS
    POSS --> POSE
```

**Verificación explícita de ausencia de ciclos:**
- `PaymentsModule` importa únicamente `[TypeOrmModule.forFeature([Payment, Order]), AuthModule]`. No importa `OrdersModule`, `InventoryModule`, `StorageModule` (global) ni `SalesModule`.
- `OrdersModule` importará unidireccionalmente a `PaymentsModule` en `BE-WOMPI-13` (flecha única `OrdersModule -> PaymentsModule`). `PaymentsModule` no importa `OrdersModule`, evitando cualquier dependencia circular o `forwardRef`.
- `SalesModule` importa `[TypeOrmModule.forFeature([...]), ProductsModule, UsersModule]`; permanece totalmente aislado de `PaymentsModule` y `OrdersModule`.
- `InventoryModule` no importa `OrdersModule`, `PaymentsModule` ni `SalesModule`.
- `StorageModule` es `@Global()` y no importa ningún módulo de dominio.

---

## 5. Matriz de Autorización por Ruta (Actual y Objetivo Wompi)

### 5.1 Guards Disponibles en el Sistema

- **Cliente registrado:** `CustomerJwtAuthGuard` (estrategia `'customer-jwt'`).
- **Cliente registrado o invitado:** `OptionalCustomerJwtAuthGuard` (rechaza `401` si hay `Bearer` inválido/expirado; permite `user = null` si no se envió `Authorization`), apoyado por `X-Cart-Token` (carrito invitado) y `X-Order-Access-Token` (consulta de orden invitado mediante hash SHA-256 `guestOrderAccessTokenHash`).
- **Staff / Administración ERP:** `JwtAuthGuard` (estrategia `'jwt'`) + `PermissionsGuard` (`@Permissions(...)` / `@RequireAnyPermission(...)`) o `RolesGuard` (`@Roles('ADMIN', 'SUPERADMIN')`).
- **Mixto (Staff + Cliente):** `OrderStatusAuthGuard` (`AuthGuard(['jwt', 'customer-jwt'])`) con verificación de propiedad (`validateCustomerOwnership`) y alcance de sucursal (`validateBranchScope`).

### 5.2 Matriz Consolidada de Autorización (Existente + Futuras Rutas Wompi)

```
┌────────────────────────────────────────────────────────┬──────────────────────────────┬──────────────────────────────────────────────────┐
│ Ruta (/api/v1/...)                                     │ Guard / Autenticación        │ Regla de Autorización y Protección               │
├────────────────────────────────────────────────────────┼──────────────────────────────┼──────────────────────────────────────────────────┤
│ POST /orders/checkout                                  │ OptionalCustomerJwtAuthGuard │ Cliente JWT o Invitado con X-Cart-Token +        │
│                                                        │                              │ Idempotency-Key (UUIDv4) + LegalAcceptances      │
├────────────────────────────────────────────────────────┼──────────────────────────────┼──────────────────────────────────────────────────┤
│ POST /ecommerce/checkout/preview                       │ OptionalCustomerJwtAuthGuard │ Cliente JWT o Invitado con x-cart-token          │
├────────────────────────────────────────────────────────┼──────────────────────────────┼──────────────────────────────────────────────────┤
│ GET /orders/:orderNumber                               │ OptionalCustomerJwtAuthGuard │ Staff (orders:read), Cliente dueño (JWT), o      │
│                                                        │                              │ Invitado con X-Order-Access-Token válido         │
├────────────────────────────────────────────────────────┼──────────────────────────────┼──────────────────────────────────────────────────┤
│ GET /customers/me/orders/*                             │ CustomerJwtAuthGuard         │ Exclusivo cliente autenticado; anti-IDOR por     │
│ POST /customers/me/orders/:orderNumber/cancel          │                              │ `customer.id` extraído del JWT                   │
├────────────────────────────────────────────────────────┼──────────────────────────────┼──────────────────────────────────────────────────┤
│ GET/PATCH/POST /admin/orders/*                         │ JwtAuthGuard + PermissionsGuard│ Staff ERP con `orders:read` o `orders:update`  │
├────────────────────────────────────────────────────────┼──────────────────────────────┼──────────────────────────────────────────────────┤
│ POST /payments/:id/refund,                             │ JwtAuthGuard + RolesGuard    │ Exclusivo roles `ADMIN` y `SUPERADMIN`           │
│ GET /payments/reconciliations/pending,                 │                              │                                                  │
│ POST /payments/:id/reconcile                           │                              │                                                  │
├────────────────────────────────────────────────────────┼──────────────────────────────┼──────────────────────────────────────────────────┤
│ POST /pos/sales, POST /pos/sales/checkout              │ JwtAuthGuard + PermissionsGuard│ Cajero/Admin con `sales:create` o `pos:checkout`│
├────────────────────────────────────────────────────────┼──────────────────────────────┼──────────────────────────────────────────────────┤
│ [FUTURA] POST /payments/wompi/webhook                  │ SIN JWT (Público S2S) +      │ Verificación criptográfica obligatoria de firma  │
│                                                        │ WompiWebhookSignatureGuard   │ HMAC de Wompi sobre rawBody + verificación de    │
│                                                        │                              │ estado real vía `WompiProvider.getTransaction`   │
├────────────────────────────────────────────────────────┼──────────────────────────────┼──────────────────────────────────────────────────┤
│ [FUTURA] GET /orders/:orderNumber/payment-status       │ OptionalCustomerJwtAuthGuard │ Dueño JWT, Invitado con `X-Order-Access-Token`   │
│                                                        │                              │ o Staff con `orders:read`                        │
├────────────────────────────────────────────────────────┼──────────────────────────────┼──────────────────────────────────────────────────┤
│ [FUTURA] POST /orders/:orderNumber/payment/retry       │ OptionalCustomerJwtAuthGuard │ Dueño JWT o Invitado con `X-Order-Access-Token`; │
│                                                        │                              │ requiere `Idempotency-Key`; desactiva link previo│
├────────────────────────────────────────────────────────┼──────────────────────────────┼──────────────────────────────────────────────────┤
│ [FUTURA] GET /orders/:id/receipt                       │ OptionalCustomerJwtAuthGuard │ Dueño JWT, Invitado con `X-Order-Access-Token`   │
│ [FUTURA] GET /orders/:id/receipt/download              │                              │ o Staff (`orders:read`). Solo si pago APPROVED.  │
└────────────────────────────────────────────────────────┴──────────────────────────────┴──────────────────────────────────────────────────┘
```

---

## 6. Exclusiones Formales de Alcance y Decisiones Abiertas

### 6.1 Exclusiones Formales de Alcance (Fuera de esta Iniciativa)

1. **ERP / POS (`SalesModule`):** Sin cambios a `PosPaymentMethod` (`CASH`, `CARD`, `TRANSFER`), ni a `PosSalesController` o `PosSalesService`.
2. **Facturación Fiscal / DTE:** El comprobante PDF retornado por Wompi (`/TransaccionCompra/{idTransaccion}/comprobante`) es un **comprobante bancario** de pago; **no** constituye ni sustituye una Factura o Crédito Fiscal Electrónico (DTE) del Ministerio de Hacienda.
3. **Automatización de Devoluciones / Reembolsos Bancarios:** Las cancelaciones de órdenes pagadas registran `PaymentStatus.REFUND_PENDING` para gestión operativa/manual (`reconcilePayment`); no se automatizan reversiones bancarias hacia Wompi.
4. **Implementación Visual Frontend:** Esta arquitectura cubre exclusivamente límites, contratos y comportamiento del backend (`backend/`).

### 6.2 Decisiones de Negocio Abiertas (Pendientes de Aprobación de Iris)

1. **Habilitación de `PAY_AT_STORE`:** Definir si `ECOMMERCE_ALLOW_PAY_AT_STORE` quedará en `true` (solo `STORE_PICKUP`) o `false` (100% prepago con `WOMPI`).
2. **Valor de `formaPago` en Wompi:** Definir qué formas de pago estarán habilitadas al crear enlaces en Wompi El Salvador (ej. `CARDS`, `AGRICOLA`, `QUICKPAY`, `BNPL`, `N1CO`).
3. **Política de TTL de Enlace Wompi vs Reserva:** Confirmar ventana de expiración del enlace online (ej. 15–30 min) separada del plazo de 72h de `PAY_AT_STORE`.
4. **Credenciales API Wompi:** Provisión segura de `WOMPI_CLIENT_ID`, `WOMPI_CLIENT_SECRET` y secreto de firma HMAC de webhook para `BE-WOMPI-03`/`04`.

---

## 7. Criterios de Aceptación Verificables (`BE-WOMPI-01`)

### Completado en `BE-WOMPI-01` (Verificable Hoy sin Credenciales)
- [x] Inventario completo de controladores, rutas, consumidores, guards y ramas de aprobación automática documentado con trazabilidad exacta a archivos fuente.
- [x] `PosPaymentMethod` (`CASH`, `CARD`, `TRANSFER`) y `SalesModule` permanecen intactos sin modificaciones.
- [x] Contratos desacoplados creados en `backend/src/module/payments/wompi/`: `WompiProvider` (`WOMPI_PROVIDER`), `PaymentInitiationPort`, `PaymentFinalizationPort`, `PaymentReceiptPort` y `EcommercePaymentMethodPolicy`.
- [x] `MockWompiProvider` implementado de forma determinista y registrado en `PaymentsModule` sin requerir `WOMPI_CLIENT_ID` ni `WOMPI_CLIENT_SECRET`.
- [x] Compilación limpia (`pnpm run build`) y pruebas unitarias en Jest verificando resolución DI de `WOMPI_PROVIDER`, lectura inmutable de órdenes históricas `CARD` e inmutabilidad de `PosPaymentMethod`.
- [x] Ausencia verificada de dependencias circulares entre `OrdersModule`, `PaymentsModule`, `InventoryModule`, `StorageModule` y `SalesModule`.

### Gated / Diferido a Tareas Posteriores o Aprobaciones de Iris
- [ ] Migración PostgreSQL para agregar `'WOMPI'` al enum `PaymentMethod` y columnas/tablas de intentos/webhooks (`BE-WOMPI-06`).
- [ ] Cliente OAuth 2.0 y cliente HTTP real contra `docs.wompi.sv` (`BE-WOMPI-03` y `BE-WOMPI-04`, requiere credenciales de Iris).
- [ ] Refactorización transaccional de `OrdersService.checkout` para eliminar aprobación automática de `CARD` y usar `WOMPI` + finalización vía webhook (`BE-WOMPI-13`).
- [ ] Decisión formal de Iris sobre `PAY_AT_STORE` (`ECOMMERCE_ALLOW_PAY_AT_STORE`) y parámetro `formaPago` de Wompi.

---

## 8. Hoja Formal de Visto Bueno y Firmas

```
═══════════════════════════════════════════════════════════════════════════════
                 APROBACIÓN DE REGISTRO DE DECISIÓN (ADR 009)
═══════════════════════════════════════════════════════════════════════════════

Estatus de Aprobación:
[ ] APROBADO SIN CONDICIONES
[X] APROBADO PARA BASE ARQUITECTÓNICA BE-WOMPI-01 (PENDIENTE CREDENCIALES E IRIS)
[ ] RECHAZADO / REQUIERE REVISIÓN

Firmas de Autorización:

________________________________________          ________________________________________
Senior NestJS & Payments Architect                Tech Lead / Product Owner (Iris)
Fecha: 15 de Diciembre de 2026                    Fecha: ____ / ____ / ________

Decisiones de Negocio (Iris):
[ ] Autorizo PAY_AT_STORE únicamente para modalidad STORE_PICKUP (ECOMMERCE_ALLOW_PAY_AT_STORE=true).
[ ] Deshabilitar PAY_AT_STORE en Ecommerce (100% prepago WOMPI).
[ ] Formas de pago Wompi autorizadas (formaPago): _____________________________
═══════════════════════════════════════════════════════════════════════════════
```
