# Guía Operativa / Runbook — Wompi Ecommerce (BE-WOMPI-40)

## 1. Supervisión y métricas clave (`WompiObservabilityService`)
- **OAuth y HTTP Wompi (`WompiAuthService`, `WompiHttpClient`)**: vigilar tasa de `401`, `429`, `5xx` y timeouts en `POST /EnlacePago` (los timeouts/5xx en `POST` quedan en `UNKNOWN`, nunca se reintentan automáticamente).
- **Intentos `UNKNOWN`**: revisar antigüedad y conteo; cualquier intento que permanezca en `UNKNOWN` más allá del umbral configurado debe conciliarse vía `WompiReconciliationSchedulerService`.
- **Cola de webhooks (`payment_webhook_events`)**: vigilar eventos en `RECEIVED` o `RETRYABLE` con `attempt_count` creciente o `last_error` persistente.
- **Comprobantes (`payment_receipts`)**: un fallo al descargar o subir el comprobante a S3 privado deja el pago en `APPROVED` intacto y programa reintento en `WompiReceiptWorkerService`.

## 2. Procedimientos operativos de contingencia
- **Webhook retrasado o perdido**: `WompiReconciliationSchedulerService.runReconciliationCycle()` consulta `GET /EnlacePago/{id}` y `GET /TransaccionCompra/{id}` y finaliza atómicamente vía `WompiPaymentFinalizationService`.
- **Expiración de enlaces**: `WompiLinkExpirationService.expireOrDeactivateAttempt()` concilia primero contra Wompi; si no existe cobro ni `UNKNOWN`, desactiva el enlace (`PUT /EnlacePago/{id}/desactivar`) y libera `InventoryReservation` (`RELEASED`).
- **Comprobante en `FAILED`**: reprocesar vía `WompiReceiptWorkerService.reprocessReceiptForAdmin(...)` o `processPendingRecoveryBatch()` sin tocar el estado `APPROVED` de la orden.
- **Rollback inmediato**: establecer `WOMPI_ENABLED=false` (ver [wompi-deployment-plan.md](file:///c:/Users/Diego/Pictures/2026/Irirs/iris-accesorios/backend/docs/wompi-deployment-plan.md)).

## 3. Referencias operativas del módulo
- [wompi-webhook.md](file:///c:/Users/Diego/Pictures/2026/Irirs/iris-accesorios/backend/docs/wompi-webhook.md)
- [wompi-reconciliation-runbook.md](file:///c:/Users/Diego/Pictures/2026/Irirs/iris-accesorios/backend/docs/wompi-reconciliation-runbook.md)
- [wompi-expiration-and-cancellation.md](file:///c:/Users/Diego/Pictures/2026/Irirs/iris-accesorios/backend/docs/wompi-expiration-and-cancellation.md)
- [wompi-receipt-storage-runbook.md](file:///c:/Users/Diego/Pictures/2026/Irirs/iris-accesorios/backend/docs/wompi-receipt-storage-runbook.md)
- [wompi-incident-runbook.md](file:///c:/Users/Diego/Pictures/2026/Irirs/iris-accesorios/backend/docs/wompi-incident-runbook.md)
- [wompi-security-checklist.md](file:///c:/Users/Diego/Pictures/2026/Irirs/iris-accesorios/backend/docs/wompi-security-checklist.md)
