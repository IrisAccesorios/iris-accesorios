# INFORME DE AUDITORÍA TÉCNICA - PARTE 2
## Análisis del Dominio Transaccional: Ventas, Pagos, POS vs. E-Commerce e Infraestructura de Inventarios

**Rol Auditor:** Domain-Driven Design (DDD) Specialist & Software Architect de Sistemas Transaccionales  
**Proyecto:** Enterprise Digital Transform — Backend Core  
**Fecha de Auditoría:** 12 de Octubre de 2026  
**Documento ID:** `backend/documents/Audit_Part2_Transactional_Domain_Analysis.md`  

---

## 1. Diagrama y Matriz del Ciclo de Vida de Ventas y Pagos

### 1.1 Diagrama de Estados Transaccionales y Transiciones

El siguiente diagrama modela el flujo end-to-end desde el carrito preliminar hasta la entrega final, destacando la interacción entre la máquina de estados de `Order`, `Payment` y el subsistema de `InventoryReservation`:

```mermaid
stateDiagram-v2
    [*] --> Cart_Active: Usuario agrega productos
    Cart_Active --> Cart_Checkout: POST /ecommerce/checkout (Idempotency-Key)
    
    state Cart_Checkout {
        [*] --> Lock_Stock: Pessimistic Write Lock en inventories
        Lock_Stock --> Create_Reservation: InventoryReservation (status=ACTIVE)
        Create_Reservation --> Order_Created: Order (status=NEW, orderNumber=8 chars)
        Order_Created --> Payment_Pending: Payment (status=PENDING, 1:1 con Order)
    }

    Payment_Pending --> Payment_Approved: Procesamiento Tarjeta (status=APPROVED)
    Payment_Pending --> Order_Cancelled_Expired: Expiración plazo (payment_deadline) / Cancelación manual
    
    state Payment_Approved {
        [*] --> Consume_Stock: Reserva pasa a CONSUMED (stock y reserved decrementan)
        Consume_Stock --> Order_Pending: Order (status=PENDING)
    }

    Order_Pending --> Order_OnRoute: Despacho a domicilio (status=ON_ROUTE)
    Order_Pending --> Order_ReadyPickup: Retiro en tienda (status=READY_FOR_PICKUP)
    
    Order_OnRoute --> Order_Delivered: Entrega confirmada (status=DELIVERED)
    Order_ReadyPickup --> Order_Delivered: Retiro completado (status=DELIVERED)

    state Order_Cancelled_Expired {
        [*] --> Release_Reservations: InventoryReservation (status=RELEASED)
        Release_Reservations --> Void_Payment: Payment pasa a CANCELLED (solo si PENDING)
        Void_Payment --> Order_Cancelled: Order (status=CANCELLED)
    }

    Order_Delivered --> [*]
    Order_Cancelled --> [*]
```

---

### 1.2 Matriz del Ciclo de Vida de la Orden (`Order`)

| Estado de la Orden (`OrderStatus`) | Condición de Entrada | Estado Asociado de `Payment` | Impacto en Inventario (`InventoryReservation`) | Eventos y Notificaciones Disparadas |
| :--- | :--- | :--- | :--- | :--- |
| **`NEW`** | Checkout completado exitosamente vía `POST /ecommerce/checkout`. | `PENDING` | `ACTIVE` (Stock reservado bloqueado con `payment_deadline`). | Creación de orden, emisión de `X-Order-Access-Token` si es invitado. |
| **`PENDING`** | Pago aprobado o pedido confirmado para pago en tienda (`PAY_AT_STORE`). | `APPROVED` o `PENDING` | `CONSUMED` (El stock físico se descuenta definitivamente). | `OrderStatusChangedEvent` -> Notificación cliente: "Pedido confirmado y en preparación". |
| **`ON_ROUTE`** | Administrador despacha pedido con método `HOME_DELIVERY`. | `APPROVED` | N/A (Ya consumido previamente). | `OrderStatusChangedEvent` -> Notificación: "Tu pedido está en camino". |
| **`READY_FOR_PICKUP`**| Pedido listo en la sucursal física (`PICKUP`). | `APPROVED` o `PENDING` | N/A (Ya consumido previamente). | `OrderStatusChangedEvent` -> Notificación: "Tu pedido está listo para retirar en sucursal". |
| **`DELIVERED`** | Paquete entregado al cliente o retirado en tienda. | `APPROVED` (Obligatorio) | N/A (Estado terminal exitoso). | `OrderStatusChangedEvent` -> Notificación: "Pedido entregado". Actualización de métricas (`customer.totalSpent`). |
| **`CANCELLED`** | Plazo de pago vencido o cancelado administrativamente. | `CANCELLED` (Solo si era `PENDING`). Si ya estaba `APPROVED`, no cambia automáticamente. | `RELEASED` (Si la reserva aún estaba `ACTIVE`). Si ya fue `CONSUMED`, **la operación es rechazada con `BadRequestException`**. | `OrderStatusChangedEvent` -> Notificación: "Pedido cancelado". |

---

### 1.3 Snapshots de Inmutabilidad Histórica (Auditoría Forense)

Para cumplir con el principio de inmutabilidad en DDD transaccional, el backend implementa los siguientes snapshots:

1. **Snapshots en `OrderItem`:**
   - `salePriceSnapshot`: Congela el precio de lista original del producto al momento de comprar (`numeric(10,2)`).
   - `discountSnapshot`: Congela el porcentaje o valor de descuento aplicado en ese instante (`numeric(5,2)`).
   - `unitPrice`: Precio unitario neto efectivo tras aplicar promociones vigentes.
   - `subtotal`: `quantity * unitPrice` calculado en servidor.
   - `size`, `color`, `sku`: Atributos físicos congelados de la variante para evitar que cambios posteriores en catálogo alteren compras pasadas.
2. **Snapshots en `OrderDelivery`:**
   - Congela datos del destinatario (`recipient_name`, `recipient_phone`).
   - Congela la dirección geográfica (`department`, `district`, `city`, `address_line`, `reference`).
   - Congela los datos de la sucursal elegida para pickup (`branch_name`, `branch_address`, `branch_phone`).
3. **Snapshots en `Order`:**
   - `customerEmail`, `customerName`, `customerPhone`: Congelados directamente en la cabecera del pedido.
   - `contact_snapshot` (`jsonb`): Respaldo completo del perfil del cliente en formato JSON estructurado.

---

## 2. Análisis de Pagos, Reversos, Devoluciones y Documentos Tributarios (DTE)

### 2.1 Inspección de la Entidad `Payment`

La entidad [`Payment`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/payments/entities/payment.entity.ts) presenta las siguientes características y restricciones:

* **Relación 1 a 1 Estricta con la Venta:**
  ```typescript
  @OneToOne(() => Order, (order) => order.payment, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'order_id' })
  order!: Order;
  ```
  Junto con el decorador `@Unique(['orderId'])`, esto impone una restricción determinante:
  - **Ausencia de Pagos Parciales (Split Payments):** Una orden solo admite un único pago por el total exacto. No es posible pagar el 50% con tarjeta y el 50% en efectivo, ni abonar en cuotas.
  - **Incapacidad de Reintento Histórico:** Si una transacción con tarjeta falla, el mismo registro debe ser reescrito o el cliente debe reiniciar el flujo. No se conserva un historial de múltiples intentos fallidos asociados a una misma orden.
* **Captura de Monto Protegida:** El método `PaymentsService.createPayment` fuerza `amount = order.totalAmount`, previniendo manipulaciones del precio por parte del cliente.
* **Métodos de Pago Soportados (`PaymentMethod`):**
  - `CARD`: Procesamiento con tarjeta de crédito/débito.
  - `PAY_AT_STORE`: Pago contra entrega o al retirar en tienda.

---

### 2.2 Análisis de Reversos y Devoluciones (Refunds / Returns)

| Aspecto Evaluado | Estado en Código | Hallazgo Técnico de Auditoría |
| :--- | :---: | :--- |
| **Transición `PaymentStatus.REFUNDED`** | Presente | Existe la función `PaymentsService.markAsRefunded` que valida que el estado previo sea `APPROVED` y estampa `refundedAt = new Date()`. |
| **Invocación del Reembolso** | **Huérfano** | `markAsRefunded` **no es invocada por ningún controlador de la API ni por `OrdersService`**. Solo existe en pruebas unitarias. |
| **Reversión Contable/Bancaria** | **Ausente** | No existe integración de webhook o API de pasarela (Stripe, Wompi, Pagadito, etc.) para reversar fondos automáticamente a la tarjeta del tarjetahabiente. |
| **Reverso de Stock al Devolver** | **Bloqueado** | En [`OrdersService.releaseOrderReservations`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/orders/orders.service.ts#L2220), si la reserva ya fue consumida (`CONSUMED`), el sistema **lanza `BadRequestException` impidiendo la cancelación** y no reingresa la mercancía al inventario. |
| **Entidad de Devolución (`Return` / `Refund`)** | **Inexistente** | No existe entidad ni tabla en base de datos para registrar motivos de devolución, estado del producto devuelto (dañado/reingresable) ni firmas de recepción. |

---

### 2.3 Diagnóstico sobre Facturación Electrónica y DTEs (El Salvador / Hacienda)

* **Documentos Tributarios Electrónicos (DTE):**
  - **100% AUSENTE en el Backend:** No existen tablas, entidades, enums ni servicios para la generación, firmado electrónico o transmisión de DTEs (Factura Electrónica, Comprobante de Crédito Fiscal - CCF, Nota de Crédito Electrónica - NCE, Nota de Débito o Comprobante de Retención) hacia el Ministerio de Hacienda de El Salvador.
* **Discriminación de Impuestos (IVA 13%):**
  - Las entidades [`Order`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/orders/entities/order.entity.ts) y [`OrderItem`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/orders/entities/order-item.entity.ts) **NO poseen columnas de impuestos** (`iva`, `tax_rate`, `tax_amount`, `subtotal_neto`). Todos los totales se calculan asumiendo montos brutos globales (`subtotal - discount_total + delivery_cost = total_amount`), lo que imposibilita la emisión de un Crédito Fiscal desglosado sin refactorizar el esquema.
* **Notas de Crédito:**
  - Sin soporte de notas de crédito comerciales ni fiscales para anular ventas facturadas.

---

## 3. Matriz Comparativa del Estado Real: POS vs. E-Commerce

Existe una asimetría técnica notable entre la ambición del producto y el estado real del código:

| Criterio de Dominio | E-Commerce (Front-End) | Punto de Venta - POS (Tienda Física) | Veredicto de Auditoría |
| :--- | :--- | :--- | :--- |
| **Madurez de Código** | **Avanzado / Productivo (v0.8.0-alpha)** | **Stub / Inexistente (0% Backend)** | El backend fue diseñado como un backend de e-commerce con ERP de compras, no como un motor POS omnicanal. |
| **Carrito vs. Venta Rápida** | `Cart` persistente (Redis/Postgres) con soporte de tokens anónimos (`X-Cart-Token`). | No existe concepto de *ticket de venta en espera* o carrito de caja rápida. | El POS carece de abstracciones de sesión de venta rápida. |
| **Gestión de Turnos y Caja** | No aplica. | **Ausente**: No existen entidades `cash_register`, `cash_shift`, `cash_count` (apertura, arqueo, corte X/Z y cierre de caja). | Inviable para operar un punto de venta físico formal. |
| **Dispositivos Periféricos** | No aplica. | Sin soporte para lectores de código de barras, gavetas de dinero o impresoras térmicas ESC/POS. | Requiere desarrollo desde cero en el frontend administrativo. |
| **Métodos de Cobro** | Tarjeta (online) y Pago en Tienda (`PAY_AT_STORE`). | No soporta pago en efectivo con cálculo de vuelto/cambio ni cobro mixto (efectivo + tarjeta). | Limitado a los dos enums de ecommerce. |
| **Control de Existencias** | Reservas temporales atómicas (`InventoryReservation`). | El POS descontaría del inventario global sin aislamiento por mostrador/tienda. | Riesgo de colisión de stock entre la tienda física y los compradores web. |

---

## 4. Inventario de Entidades Maestras, Campos Clave y Relaciones Físicas (FKs)

A continuación se detalla la topología de la base de datos para los agregados raíz del sistema:

```mermaid
erDiagram
    BRANCHES ||--o{ CUSTOMER_ADDRESSES : "permite retiro"
    BRANCHES ||--o{ ORDER_DELIVERIES : "pickup location"
    
    CUSTOMERS ||--o{ CUSTOMER_ADDRESSES : "tiene"
    CUSTOMERS ||--o{ CARTS : "posee"
    CUSTOMERS ||--o{ ORDERS : "realiza"
    CUSTOMERS ||--o{ CUSTOMER_FAVORITES : "guarda"
    
    CARTS ||--o{ CART_ITEMS : "contiene"
    PRODUCTS ||--o{ CART_ITEMS : "referencia"
    
    INVENTORIES ||--|| PRODUCTS : "publica (1:1)"
    INVENTORIES ||--o{ INVENTORY_DETAILS : "desglosa en variantes"
    INVENTORIES ||--o{ INVENTORY_RESERVATIONS : "reserva stock"
    
    ORDERS ||--o{ ORDER_ITEMS : "contiene"
    ORDERS ||--|| ORDER_DELIVERIES : "tiene entrega (1:1)"
    ORDERS ||--|| PAYMENTS : "vincula pago (1:1)"
    ORDERS ||--o{ ORDER_STATUS_HISTORY : "registra auditoria"
    ORDERS ||--o{ INVENTORY_RESERVATIONS : "origina reserva"
    
    PRODUCTS ||--o{ ORDER_ITEMS : "adquiere"
```

### 4.1 Fichas Técnicas de Entidades Core

#### A. Agregado Catálogo e Inventario: `Product`, `Inventory`, `InventoryDetail`
* **[`Product`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/products/entities/product.entity.ts):**
  - **PK:** `id` (`uuid`).
  - **Campos Clave:** `commercial_name`, `sale_price` (`numeric(10,2)`), `discount` (`numeric(5,2)`), `status` (`DRAFT`, `PUBLISHED`, `ARCHIVED`), `is_published` (`boolean`), `discount_starts_at`, `discount_ends_at`.
  - **FKs:** 
    - `inventory_id` -> `inventories(id)` (`UNIQUE`, `1:1`, `ON DELETE SET NULL`).
    - `created_by`, `updated_by` -> `users(id)` (`ON DELETE SET NULL`).
  - **Soft Delete:** Habilitado (`deleted_at timestamptz`).
* **[`Inventory`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/inventory/entities/inventory.entity.ts):**
  - **PK:** `id` (`uuid`).
  - **Campos Clave:** `product_name`, `brand`, `stock` (`numeric(12,4)`), `reserved` (`numeric(12,4)`), `status`.
  - **FKs:** 
    - `product_id` -> `products(id)` (`1:1`).
    - `supplier_id` -> `suppliers(id)` (`ON DELETE SET NULL`).
    - `category_id` -> `categories(id)` (`ON DELETE SET NULL`).
    - `purchase_id` -> `supplier_purchases(id)` (`ON DELETE SET NULL`).
  - **Observación Crítica:** **NO posee `branch_id`**. El inventario es un almacén central único global.
* **[`InventoryDetail`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/inventory/entities/inventory-detail.entity.ts):**
  - **PK:** `id` (`uuid`).
  - **Campos Clave:** `sku` (`varchar(100)`, `UNIQUE`), `size`, `color` (`hex format`), `stock` (`integer`), `unit_cost` (`numeric(10,2)`), `min_stock` (`integer`).
  - **FKs:** 
    - `inventory_id` -> `inventories(id)` (`CASCADE`).
    - `purchase_item_id` -> `supplier_purchase_items(id)` (`SET NULL`).

#### B. Agregado Geografía y Sucursales: `Branch`
* **[`Branch`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/branches/entities/branch.entity.ts):**
  - **PK:** `id` (`uuid`).
  - **Campos Clave:** `code` (`varchar(50)`, `UNIQUE`), `name`, `address`, `phone`, `is_active`, `allows_pickup`.
  - **FKs:**
    - `department_id` -> `departments(id)` (`SET NULL`).
    - `district_id` -> `districts(id)` (`SET NULL`).
  - **Uso en Negocio:** Funciona como punto geográfico y centro de retiro de pedidos ecommerce (`PICKUP`). No cuenta con registros de existencias locales asignadas.

#### C. Agregado Cliente: `Customer`
* **[`Customer`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/customers/entities/customer.entity.ts):**
  - **PK:** `id` (`uuid`).
  - **Campos Clave:** `full_name`, `dui` (`varchar(20)`, `UNIQUE`, formato salvadoreño validado), `email` (`UNIQUE`), `phone` (prefijo `+503`), `total_spent` (`numeric(10,2)`), `total_orders`, `last_order_at`.
  - **Relaciones:** 
    - `addresses` -> `1:N` con `customer_addresses`.
    - `orders` -> `1:N` con `orders`.
    - `favorites` -> `1:N` con `customer_favorites`.
    - `authSessions` -> `1:N` con `ecommerce_auth_sessions`.
  - **Soft Delete:** Habilitado (`deleted_at timestamptz`).

#### D. Agregado Ventas y Pagos: `Order`, `OrderItem`, `Payment`
* **[`Order`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/orders/entities/order.entity.ts):**
  - **PK:** `id` (`uuid`).
  - **Campos Clave:** `orderNumber` (`varchar(8)`, `UNIQUE`), `subtotal`, `discount_total`, `delivery_cost`, `total_amount`, `status`, `delivery_method`, `payment_deadline`.
  - **FKs:**
    - `customer_id` -> `customers(id)` (`SET NULL`).
    - `guest_customer_id` -> `guest_customers(id)` (`SET NULL`).
    - `deliveryId` -> `order_deliveries(id)` (`SET NULL`).
  - **Soft Delete:** **NO TIENE** (`Order` no extiende de `BaseEntity`, borrado histórico directo impedido por integridad).
* **[`OrderItem`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/orders/entities/order-item.entity.ts):**
  - **PK:** `id` (`uuid`).
  - **FKs:** `order_id` -> `orders(id)` (`CASCADE`), `product_id` -> `products(id)`.
* **[`Payment`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/payments/entities/payment.entity.ts):**
  - **PK:** `id` (`uuid`).
  - **Campos Clave:** `payment_method`, `status`, `amount`, `currency`, `transaction_id`, `card_last_four`, `approved_at`, `refunded_at`.
  - **FK:** `order_id` -> `orders(id)` (`1:1`, `RESTRICT`, `UNIQUE`).

---

## 5. Dictamen del Especialista DDD y Recomendaciones de Evolución

### 5.1 Conclusión Técnica del Dominio
1. **Robusto en Checkout E-Commerce:** El flujo de compra en línea cuenta con un diseño de alta calidad: bloqueos pesimistas para stock, reservas temporales idempotentes y snapshots de auditoría inmutables en los ítems de la orden.
2. **Brecha Crítica en POS:** El módulo POS está ausente en el backend y solo existe como un componente stub en el frontend administrativo.
3. **Brecha Fiscal y Tributaria:** La ausencia de separación de impuestos (IVA) y de un módulo de DTEs representa una barrera de cumplimiento tributario que debe subsanarse antes de poner en marcha transacciones comerciales formales en El Salvador.

### 5.2 Plan de Refactorización Sugerido

```
[FASE 1: Modelo Fiscal]
  - Desagregar IVA (13%) en Order y OrderItem (neto, iva, total).
  - Diseñar entidad DteTransaction (tipo DTE, sello de recepción, código de generación, JSON Hacienda).

[FASE 2: Circuito de Devoluciones]
  - Crear agregado Return / ReturnItem.
  - Implementar OrdersService.processReturn con reingreso de stock (Restock Movement) y transición de Payment a REFUNDED.

[FASE 3: Multialmacén y POS]
  - Vincular Inventory / InventoryDetail con Branch mediante tabla intermedia branch_inventories.
  - Crear módulo PosModule con entidades CashRegister, CashShift y soporte de pagos mixtos (Split Payments).
```
