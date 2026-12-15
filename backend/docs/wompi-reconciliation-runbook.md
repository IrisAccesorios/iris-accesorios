# Runbook Operativo — Conciliación y Recuperación Wompi (BE-WOMPI-27)

## Alcance
Procedimiento operativo para recuperar pagos Wompi cuando webhooks se pierden, llegan tarde o el proveedor sufre degradación temporal (`429`/`5xx`/timeout).

## Funcionamiento automático
- `WompiReconciliationSchedulerService` ejecuta ciclos periódicos con exclusión mutua en PostgreSQL (`pg_try_advisory_lock(84729103)`).
- Consulta intentos pendientes mediante `PaymentAttemptRepository.findPendingReconciliationBatch`.
- **Con `externalLinkId`:** consulta `GET /EnlacePago/{id}` y `GET /TransaccionCompra/{id}`, verifica con `WompiTransactionVerificationService` y finaliza con `PaymentFinalizationPort`.
- **En `UNKNOWN` sin `externalLinkId`:** consulta `GET /EnlacePago?identificadorEnlaceComercio=<ref>`.
- **Rate limit (`429` / `5xx`):** respeta `Retry-After` y backoff exponencial actualizando `nextReconcileAt` sin marcar intentos como `FAILED`.
- **Sin actividad:** mantiene el enlace vigente (`ACTIVE`) hasta superar `expiresAt + reconciliationMarginMinutes`.

## Alertas operativas
1. `[BE-WOMPI-27][ALERT_PROLONGED_UNKNOWN]`:
   - Verificar conectividad OAuth/API hacia Wompi.
   - Revisar en consola Wompi si existe transacción por `identificadorEnlaceComercio`.
2. `[BE-WOMPI-27][ALERT_AMBIGUOUS_LINK]`:
   - No emitir nuevos cobros. Validar en consola Wompi cuál enlace recibió pago real antes de cualquier acción manual.
3. **Tras caída prolongada del proveedor:**
   - Una vez restablecida la API de Wompi, el scheduler reanuda automáticamente usando `nextReconcileAt` sin duplicar cobros ni sobre-vender inventario.
