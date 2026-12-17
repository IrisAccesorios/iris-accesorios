# Diseño Transaccional de `PaymentAttempt` e Índices (`BE-WOMPI-07`)

**Documento ID:** `backend/documents/BE-WOMPI-07_PaymentAttempt_Schema_and_Indexes.md`  
**Entidad:** [payment-attempt.entity.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/entities/payment-attempt.entity.ts)  
**Política de Estados:** [payment-attempt-state.policy.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/domain/payment-attempt-state.policy.ts)  
**Repositorio:** [payment-attempt.repository.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/repositories/payment-attempt.repository.ts)  
**Migración:** [1795900001000-CreatePaymentAttemptsTable.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/database/migrations/1795900001000-CreatePaymentAttemptsTable.ts)

---

## 1. Modelo Relacional `Order -> Payment -> PaymentAttempt`

1. **`orders` 1:1 `payments`**: se preserva `@Unique(['orderId'])` en [payment.entity.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/entities/payment.entity.ts). Múltiples reintentos nunca duplican filas en `payments`.
2. **`payments` 1:N `payment_attempts`**: cada intento de enlace Wompi se registra en `payment_attempts` con `payment_id` (`ON DELETE RESTRICT`) y `attempt_number >= 1`.

---

## 2. Esquema de Columnas de `public.payment_attempts`

| Columna | Tipo PostgreSQL | Null | Descripción |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` PK (`uuid_generate_v4()`) | No | Identificador único del intento. |
| `payment_id` | `uuid` FK (`payments.id`) | No | Pago padre de la orden. |
| `provider` | `payment_provider_enum` (`WOMPI`) | No | Proveedor externo (`default 'WOMPI'`). |
| `attempt_number` | `integer` (`CHECK >= 1`) | No | Secuencial por pago (`1, 2, ...`). |
| `merchant_reference` | `varchar(100)` | No | Referencia comercial única enviada como `identificadorEnlaceComercio`. |
| `external_link_id` | `varchar(100)` | Sí | `idEnlace` normalizado de Wompi (`CHK` no blanco). |
| `payment_url` | `varchar(1000)` | Sí | URL oficial HTTPS validada antes de persistir. |
| `expires_at` | `timestamptz` | No | Vigencia límite del intento alineada a reserva. |
| `environment` | `payment_attempt_environment_enum` (`test`, `production`) | No | Ambiente efectivo del enlace. |
| `status` | `payment_attempt_status_enum` | No | Estado del intento (`default 'CREATING'`). |
| `transaction_id` | `varchar(255)` | Sí | `idTransaccion` confirmado por Wompi (`CHK` no blanco). |
| `authorization_code` | `varchar(120)` | Sí | Código de autorización bancaria. |
| `confirmed_at` | `timestamptz` | Sí | Fecha/hora de confirmación bancaria verificada. |
| `next_reconcile_at` | `timestamptz` | Sí | Próxima evaluación programada para conciliación. |
| `reconcile_attempts` | `integer` (`default 0`, `CHECK >= 0`) | No | Contador de ciclos de conciliación ejecutados. |
| `failure_reason` | `varchar(500)` | Sí | Motivo sanitizado (sin tokens ni PII). |
| `created_at` / `updated_at` | `timestamptz` | No | Auditoría automática. |

---

## 3. Restricciones de Unicidad e Índices

| Nombre | Columnas | Condición Parcial | Propósito |
| :--- | :--- | :--- | :--- |
| `UQ_payment_attempts_merchant_reference` | `(merchant_reference)` | — | Búsqueda y rechazo de referencias duplicadas. |
| `UQ_payment_attempts_payment_attempt_number` | `(payment_id, attempt_number)` | — | Numeración secuencial única por pago. |
| `UQ_payment_attempts_provider_env_external_link` | `(provider, environment, external_link_id)` | `WHERE external_link_id IS NOT NULL` | Evita reutilizar un mismo `idEnlace` en el mismo ambiente. |
| `UQ_payment_attempts_provider_transaction` | `(provider, transaction_id)` | `WHERE transaction_id IS NOT NULL` | Impide aplicar la misma transacción Wompi a dos órdenes/intentos. |
| `UQ_payment_attempts_single_chargeable_per_payment` | `(payment_id)` | `WHERE status IN ('CREATING', 'ACTIVE', 'UNKNOWN')` | Doble defensa física (junto con `SELECT ... FOR UPDATE` en `payments`) garantizando **máximo 1 intento cobrable abierto** por pago. |
| `IDX_payment_attempts_status_expires_at` | `(status, expires_at)` | — | Barrido de expiración de enlaces vencidos. |
| `IDX_payment_attempts_status_next_reconcile` | `(status, next_reconcile_at)` | `WHERE status IN ('CREATING', 'ACTIVE', 'UNKNOWN')` | Consulta por lotes del worker conciliador (`BE-WOMPI-27`). |

---

## 4. Matriz de Transiciones Autorizadas (`PaymentAttemptStatus`)

- **Estados cobrables/abiertos:** `CREATING`, `ACTIVE`, `UNKNOWN`
- **Estados terminales (sin transición de salida):** `APPROVED`, `FAILED`, `EXPIRED`, `DISABLED`

| Estado Origen | Estados Destino Autorizados |
| :--- | :--- |
| `CREATING` | `ACTIVE`, `UNKNOWN`, `FAILED` |
| `ACTIVE` | `APPROVED`, `FAILED`, `EXPIRED`, `DISABLED`, `UNKNOWN` |
| `UNKNOWN` | `ACTIVE`, `APPROVED`, `FAILED`, `EXPIRED`, `DISABLED` |
| `APPROVED` | *(Ninguno — terminal)* |
| `FAILED` | *(Ninguno — terminal)* |
| `EXPIRED` | *(Ninguno — terminal)* |
| `DISABLED` | *(Ninguno — terminal)* |

---

## 5. Consulta del Conciliador y Verificación `EXPLAIN` en PostgreSQL

> [!NOTE]
> En el entorno local sin conexión a la base de datos remota, el plan de consulta real debe verificarse tras aplicar la migración en una instancia PostgreSQL de pruebas.

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, payment_id, merchant_reference, external_link_id, status, next_reconcile_at, expires_at
FROM public.payment_attempts
WHERE status IN ('CREATING', 'ACTIVE', 'UNKNOWN')
  AND environment = 'test'
  AND (next_reconcile_at IS NULL OR next_reconcile_at <= NOW())
ORDER BY next_reconcile_at ASC NULLS FIRST, created_at ASC
LIMIT 50;
```

- **Plan esperado:** `Limit -> Sort -> Index Scan / Bitmap Index Scan` sobre `IDX_payment_attempts_status_next_reconcile` (gracias a que el predicado `status IN ('CREATING', 'ACTIVE', 'UNKNOWN')` coincide con la cláusula `WHERE` del índice parcial), evitando `Seq Scan` sobre intentos históricos terminales (`APPROVED`, `FAILED`, `EXPIRED`, `DISABLED`).
