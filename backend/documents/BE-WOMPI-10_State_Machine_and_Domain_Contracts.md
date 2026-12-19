# Máquina de Estados y Contratos de Dominio Wompi (`BE-WOMPI-10`)

**Documento ID:** `backend/documents/BE-WOMPI-10_State_Machine_and_Domain_Contracts.md`  
**Motor de Reglas:** [wompi-payment-state-machine.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/domain/wompi-payment-state-machine.service.ts)  
**Contratos:** [wompi-domain.contracts.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/domain/wompi-domain.contracts.ts)  
**Errores Estables:** [wompi-domain-errors.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/domain/wompi-domain-errors.ts)  
**Eventos Outbox:** [wompi-outbox-events.constants.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/domain/wompi-outbox-events.constants.ts)

---

## 1. Inventario Real de Estados y Mapeo Tripartito (Sin Equivalencias Falsas)

| Dominio | Valores Reales | Significado |
| :--- | :--- | :--- |
| **`OrderStatus`** | `NEW`, `PENDING`, `ON_ROUTE`, `READY_FOR_PICKUP`, `DELIVERED`, `CANCELLED` | `NEW`: creada pendiente de pago online. `PENDING`: pago confirmado y pase a preparación (`NEW -> PENDING`). |
| **`PaymentStatus`** | `PENDING`, `APPROVED`, `FAILED`, `CANCELLED`, `REFUND_PENDING`, `REFUNDED`, `REFUND_FAILED` | Estado financiero único 1:1 de la orden en `payments`. |
| **`PaymentAttemptStatus`** | `CREATING`, `ACTIVE`, `UNKNOWN`, `APPROVED`, `FAILED`, `EXPIRED`, `DISABLED` | Ciclo de vida granular de cada enlace `PaymentAttempt` (1:N bajo `Payment`). |

### Invariantes Base
1. Todo checkout `WOMPI` inicia estrictamente en `(OrderStatus.NEW, PaymentStatus.PENDING, PaymentAttemptStatus.CREATING)`. **Prohibido** crear o iniciar un pago `WOMPI` en `APPROVED`.
2. Órdenes históricas `CARD` y flujos `PAY_AT_STORE` conservan intacta su semántica previa.
3. Un timeout/error `5xx`/red externa lleva el intento a `PaymentAttemptStatus.UNKNOWN`, mantiene `PaymentStatus.PENDING` y **prohíbe** liberar stock por suposición.
4. La transición a `PaymentStatus.APPROVED` exige `VerifiedWompiPaymentEvidence` originada exclusivamente en `WEBHOOK_VERIFIED_VIA_API` o `RECONCILIATION_VERIFIED_VIA_API` (nunca `BROWSER_REDIRECT`, `CHECKOUT_CREATION`, `CARD_SIMULATION` ni `ADMIN_MANUAL`).

---

## 2. Diagramas de Estados y Flujos (`Mermaid`)

### Ciclo de Vida de `PaymentAttempt` y Relación con `Payment` / `Order`

```mermaid
stateDiagram-v2
    [*] --> CREATING: "Checkout WOMPI (Order=NEW, Payment=PENDING)"
    CREATING --> ACTIVE: "POST /EnlacePago 200 OK"
    CREATING --> UNKNOWN: "Timeout / Red / 5xx ambiguo"
    CREATING --> FAILED: "Rechazo determinista 4xx antes de enlace"
    ACTIVE --> APPROVED: "VerifiedWompiPaymentEvidence (Order NEW->PENDING)"
    ACTIVE --> UNKNOWN: "Timeout / 5xx en consulta"
    ACTIVE --> FAILED: "Transaccion rechazada verificada"
    ACTIVE --> EXPIRED: "TTL expirado verificado sin cobro"
    ACTIVE --> DISABLED: "Enlace desactivado antes de reintento o cancelacion"
    UNKNOWN --> ACTIVE: "GET /EnlacePago confirma enlace abierto"
    UNKNOWN --> APPROVED: "GET /TransaccionCompra confirma cobro"
    UNKNOWN --> FAILED: "Verificado no cobrado o fallido"
    UNKNOWN --> EXPIRED: "Verificado vencido sin cobro"
    UNKNOWN --> DISABLED: "Verificado desactivado sin cobro"
```

### Escenarios de Aprobación, Duplicados, Cancelación y Pago Tardío

```mermaid
flowchart TD
    E["Evidencia VerifiedWompiPaymentEvidence"] --> C{"Payment ya APPROVED?"}
    C -- "Si, mismo transactionId" --> NOOP["IDEMPOTENT_NOOP (sin re-consumir stock ni eventos)"]
    C -- "Si, distinto transactionId" --> CONF["Error PAYMENT_INCIDENT_CONFLICT + Revision"]
    C -- "No (PENDING)" --> S{"Order == CANCELLED o sin stock?"}
    S -- "Si" --> LATE["LATE_INCIDENT: guarda evidencia, NO confirma pedido, emite payment.wompi.late_incident"]
    S -- "No (NEW con stock)" --> R{"Reserva ya consumida?"}
    R -- "Si" --> RERR["Error RESERVATION_ALREADY_CONSUMED"]
    R -- "No" --> OK["Order=PENDING, Payment=APPROVED, Attempt=APPROVED, consume reserva, emite Outbox tras commit"]
```

---

## 3. Reglas de Cancelación e Incidencias por Pago Tardío

- **Cancelación permitida:** solo cuando `Payment.status !== APPROVED` y no existe un intento abierto (`CREATING`, `ACTIVE`, `UNKNOWN`) pendiente de verificación bancaria.
- **Cancelación bloqueada (`ORDER_CANCELLATION_BLOCKED_BY_PAYMENT` — `409`):** si `Payment.status === APPROVED` o existe un intento `CREATING`/`ACTIVE`/`UNKNOWN` sin conciliar.
- **Incidencia por pago tardío (`LatePaymentIncidentRecord`):**
  - Tipos: `LATE_PAYMENT_AFTER_CANCELLATION` y `LATE_PAYMENT_WITHOUT_STOCK`.
  - Estados: `OPEN`, `UNDER_REVIEW`, `RESOLVED`.
  - Conserva `transactionId`, `authorizationCode`, `amountCents`, `currency='USD'`, `bankVerifiedAt`; bloquea `confirmOrderAllowed=false` (cero sobreventa) y `automaticRefundAllowed=false`.

---

## 4. Catálogo de Códigos de Error Estables y Serialización Pública

Todos los errores públicos se normalizan mediante `serializeWompiPublicError` al formato `{ success: false, error: { code, message, details? }, timestamp }` sin exponer stack traces, respuestas del banco, headers externos, `client_secret` ni tokens:

| Código | HTTP | Uso |
| :--- | :---: | :--- |
| `PAYMENT_METHOD_NOT_ALLOWED` | `422` | Rechazo de `CARD` u otro método bloqueado en Ecommerce. |
| `PAYMENT_METHOD_DISABLED` | `422` | Método deshabilitado por configuración comercial. |
| `PAYMENT_PROVIDER_UNAVAILABLE` | `503` | `WOMPI_ENABLED=false` o error técnico de comunicación con Wompi/OAuth. |
| `PAYMENT_APPROVAL_EVIDENCE_REQUIRED` | `403` | Intento de aprobar pago sin evidencia verificada (redirect/manual/simulación). |
| `ORDER_CANCELLATION_BLOCKED_BY_PAYMENT` | `409` | Cancelación rechazada por pago aprobado o intento abierto/ambiguo. |
| `INVALID_PAYMENT_STATE_TRANSITION` | `409` | Transición de estado inválida. |
| `PAYMENT_LINK_EXPIRED` | `409` | Enlace Wompi expirado. |
| `PAYMENT_RETRY_NOT_ALLOWED` | `409` | Reintento bloqueado por estado del pago/orden. |
| `PAYMENT_INCIDENT_CONFLICT` | `409` | Confirmación conflictiva con distinto `transactionId`. |
| `PAYMENT_INVARIANT_VIOLATION` | `409` | Discrepancia de monto, moneda, ambiente o estado inicial. |
| `RESERVATION_ALREADY_CONSUMED` | `409` | Protección contra doble consumo de reserva/Kardex. |

---

## 5. Mapa de Eventos Outbox (Emitidos Exclusivamente Tras Commit)

| Evento | Cuándo se Encola (`OrderOutboxService.enqueue(tx)`) | Consumidores | Clave de Idempotencia |
| :--- | :--- | :--- | :--- |
| `order.status_changed` | Transición atómica `NEW -> PENDING` o `NEW -> CANCELLED` dentro de la transacción | `OrderEventsPublisherService`, `OrderStatusNotificationListener` | `order.status_changed:<orderId>:<from>-><to>` |
| `payment.wompi.approved` | Confirmación bancaria verificada con transición a `APPROVED` | `WompiReceiptRecoveryWorker`, limpieza selectiva de carrito, métricas/notificación | `payment.wompi.approved:<paymentId>:<transactionId>` |
| `payment.wompi.late_incident` | Evidencia `APPROVED` sobre orden `CANCELLED` o sin stock disponible | `WompiReceiptRecoveryWorker`, alerta operativa de incidencia | `payment.wompi.late_incident:<orderId>:<transactionId>` |

---

## 6. Contratos de Servicio para Día 2 y Día 3

Definidos en [wompi-domain.contracts.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/domain/wompi-domain.contracts.ts):
- `WompiCheckoutOrchestratorContract` (`initiateCheckout`, `retryCheckoutAttempt`)
- `WompiPaymentFinalizerContract` (`finalizeApprovedPayment`, `finalizeRejectedOrExpiredAttempt`)
- `WompiReconciliationWorkerContract` (`reconcilePendingBatch`)
- `WompiReceiptPersistenceContract` (`enqueueReceiptForApprovedPayment`)
