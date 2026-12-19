# Runbook Operativo de Incidentes y Recuperación Wompi (BE-WOMPI-36)

## 1. Datos mínimos requeridos para investigar un incidente
- `correlationId`
- `orderNumber` (o `orderId`)
- `merchantReference` (`identificadorEnlaceComercio`)
- `transactionId` (si ya existe en `payment_attempts` o `payment_webhook_events`)

> **Prohibición estricta:** Nunca ejecutar ni instruir una aprobación manual de pago en BD sin evidencia bancaria verificada obtenida vía API de Wompi (`GET /TransaccionCompra/{id}`).

## 2. Procedimiento seguro de verificación y recuperación
1. Consultar trazabilidad completa en BD usando `PaymentWebhookEventRepository.findAuditTrailByOrderId` / `findAuditTrailByCorrelationId`.
2. Si el intento está en `UNKNOWN` o `ACTIVE` sin webhook recibido:
   - Ejecutar consulta autoritativa `GET /EnlacePago/{id}` (o filtro `identificadorEnlaceComercio`) y `GET /TransaccionCompra/{id}`.
   - Si Wompi confirma `ExitosaAprobada`, el conciliador (`WompiReconciliationSchedulerService`) finaliza automáticamente vía `WompiPaymentFinalizationService`.
3. Si hubo caída de S3 (`NeonStorageService`) y el `PaymentReceipt` quedó `PENDING` o `FAILED`:
   - Confirmar que `Payment` y `Order` siguen `APPROVED` (no revertir el pago).
   - Una vez restablecido S3, ejecutar `POST /api/v1/payments/wompi/receipts/:receiptId/reprocess` (ADMIN/SUPERADMIN) o esperar el ciclo automático de `WompiReceiptWorkerService`.

## 3. Flujo de escalamiento
1. **Nivel 1 (Operaciones / Soporte Iris):** Recopilar `orderNumber`, `correlationId` y estado visible; verificar si `receiptStatus` es `PENDING`/`FAILED`.
2. **Nivel 2 (Responsable Técnico Backend):** Revisar alertas `[ALERT_PROLONGED_UNKNOWN_ATTEMPTS]`, `[ALERT_WEBHOOK_BACKLOG]`, `[ALERT_DISCREPANCY_*]` y `[ALERT_LATE_PAYMENT_INCIDENT]`.
3. **Nivel 3 (Comercial Iris / Banco):** En incidentes de pago tardío (`LATE_PAYMENT_*`) o discrepancia de monto, coordinar resolución con el cliente o reembolso bancario autorizado (sin reembolsos simulados).
