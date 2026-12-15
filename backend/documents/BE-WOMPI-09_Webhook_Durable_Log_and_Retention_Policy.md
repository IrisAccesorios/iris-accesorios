# Registro Durable de Webhooks, Auditoría y Política de Retención (`BE-WOMPI-09`)

**Documento ID:** `backend/documents/BE-WOMPI-09_Webhook_Durable_Log_and_Retention_Policy.md`  
**Entidad:** [payment-webhook-event.entity.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/entities/payment-webhook-event.entity.ts)  
**Deduplicación:** [wompi-webhook-dedup.util.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/webhook/wompi-webhook-dedup.util.ts)  
**Sanitizador Allowlist:** [wompi-webhook-payload-sanitizer.util.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/webhook/wompi-webhook-payload-sanitizer.util.ts)  
**Repositorio:** [payment-webhook-event.repository.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/repositories/payment-webhook-event.repository.ts)  
**Migración:** [1795900003000-CreatePaymentWebhookEventsTable.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/database/migrations/1795900003000-CreatePaymentWebhookEventsTable.ts)

---

## 1. Esquema Durable y Deduplicación (`payment_webhook_events`)

- El método `recordInboundEvent` persiste el evento en PostgreSQL **antes de emitir cualquier respuesta `2xx`** al proveedor. Ante error de escritura, se ejecuta rollback completo y se propaga la excepción.
- **Unicidad idempotente:** `UNIQUE (provider, deduplication_key)` (`UQ_payment_webhook_events_provider_dedup_key`) con `INSERT ... ON CONFLICT DO NOTHING` retorna `{ status: 'CREATED' | 'DUPLICATE', event }`.
- **Derivación determinista de `deduplicationKey`:**
  1. **Primaria:** `id:<sha256>` sobre identidad normalizada (`IdTransaccion`, `ResultadoTransaccion`, `IdIntentoPago`, `EnlacePago.Id`).
  2. **Respaldo seguro:** `raw:<sha256>` sobre `rawBody` si falta algún identificador primario (o `canon:<sha256>` sobre el JSON sanitizado ordenado).

---

## 2. Minimización de Datos (`sanitizedPayload`)

El extractor [wompi-webhook-payload-sanitizer.util.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/webhook/wompi-webhook-payload-sanitizer.util.ts) aplica una **lista blanca estricta**:

- **Campos conservados:** `idTransaccion`, `idIntentoPago`, `resultadoTransaccion`, `codigoAutorizacion`, `fechaTransaccion`, `monto`, `cantidad`, `esProductiva`, `formaPagoUtilizada`, `moduloUtilizado`, `aplicativo.id`, `enlacePago.id`, `enlacePago.identificadorEnlaceComercio`.
- **Campos estrictamente descartados:** `cliente` (`Email`, `Nombre`, teléfono, DUI, dirección), PAN/número de tarjeta, CVV, vencimiento, tokens OAuth, `wompi_hash`, cabeceras secretas y `rawBody` completo.

---

## 3. Concurrencia con `FOR UPDATE SKIP LOCKED`, Leases y Recuperación

| Estado | Significado | Transiciones Permitidas |
| :--- | :--- | :--- |
| `RECEIVED` | Persistido en recepción, listo para el worker | `-> PROCESSING` |
| `RETRYABLE` | Fallo recuperable programado para `next_attempt_at` | `-> PROCESSING` |
| `PROCESSING` | Reclamado por `lease_owner` hasta `lease_expires_at` | `-> PROCESSED`, `-> RETRYABLE`, `-> PROCESSING` *(solo si expiró `lease_expires_at <= now`)* |
| `PROCESSED` | Procesado definitivamente (terminal) | *(Ninguna — no vuelve a procesarse)* |

- `claimDueEventsBatch` ejecuta `SELECT ... FOR UPDATE SKIP LOCKED` apoyado en `IDX_payment_webhook_events_poll_due` (`status IN ('RECEIVED', 'RETRYABLE')`) e `IDX_payment_webhook_events_stale_lease` (`status = 'PROCESSING'`), garantizando que dos workers concurrentes nunca adquieran el mismo evento ni queden eventos huérfanos tras un reinicio.
- `markProcessed` y `markRetryable` exigen coincidencia de `leaseOwner === workerId` bajo lock pesimista para impedir sobreescrituras tardías de workers expirados.

---

## 4. Trazabilidad Completa y Restricción de Acceso

- **Cadena correlacionada:** `Order` (`order_id`) ↔ `Payment` (`payment_id`) ↔ `PaymentAttempt` (`payment_attempt_id`, `transaction_id`, `merchant_reference`, `external_link_id`) ↔ `PaymentWebhookEvent` (`correlation_id`, alineado con `OrderOutbox.correlationId` y `OrderStatusHistory.correlationId`).
- Consultas internas de auditoría: `findAuditTrailByOrderId`, `findAuditTrailByTransactionId` y `findAuditTrailByCorrelationId`.
- **Aislamiento de acceso:** ningún DTO ni controlador de cliente o invitado (`OrdersController`, `CustomerOrdersController`, `PaymentsController`) expone registros de `PaymentWebhookEvent`.

---

## 5. Política de Retención y Purga Segura

- Retención configurable mediante `WOMPI_WEBHOOK_RETENTION_DAYS` (default **90 días**, rango `[30, 3650]`).
- `purgeExpiredProcessedEvents(cutoffDate, limit)` elimina por lotes **únicamente** filas en estado `PROCESSED` con `processed_at < cutoffDate`.
- Nunca elimina eventos en `RECEIVED`, `PROCESSING` o `RETRYABLE`, y mantiene intactos `Order`, `Payment` y `PaymentReceipt`.
