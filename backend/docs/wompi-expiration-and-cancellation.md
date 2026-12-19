# Vencimiento, Cancelación y Protocolo de Pago Tardío Wompi (BE-WOMPI-28)

## Tiempos de gracia y vigencia
- `WOMPI_RESERVATION_TTL_MINUTES` (default `15` min): vigencia de las reservas y de `vigencia.fechaFin` del enlace Wompi en UTC.
- `WOMPI_RECONCILIATION_MARGIN_MINUTES` (default `5` min): margen de gracia posterior a `expiresAt` antes de expirar definitivamente un enlace `ACTIVE` sin actividad.

## Reglas antes de expirar o cancelar
1. Consultar obligatoriamente `GET /EnlacePago/{id}` (y `GET /TransaccionCompra/{id}` si hay transacción) antes de marcar `EXPIRED`/`DISABLED`.
2. Si el cliente alcanzó a pagar justo antes del vencimiento, finalizar mediante `WompiPaymentFinalizationService` (BE-WOMPI-25) en lugar de cancelar.
3. Desactivar en Wompi con `PUT /EnlacePago/{id}/desactivar` y re-verificar posible carrera post-desactivación.
4. Ante fallos transitorios de transporte, marcar `UNKNOWN` y **no** liberar reservas.
5. Liberar reservas únicamente tras confirmar ausencia de cobro (`releaseOrderReservations`, sin Kardex positivo).

## Protocolo ante pago tardío sobre orden cancelada/expirada
- Conservar evidencia bancaria completa (`transactionId`, `authorizationCode`, monto) y marcar `PaymentStatus.APPROVED` sin sobre-vender ni confirmar despacho.
- Registrar evento `payment.wompi.late_incident` en Outbox e historial `INCIDENCIA_FINANCIERA` para resolución operativa (reembolso manual autorizado o coordinación con el cliente; nunca reembolso simulado automático).
