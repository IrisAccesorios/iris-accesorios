# Plan de Despliegue Controlado y Rollback — Integración Wompi Ecommerce (BE-WOMPI-40)

## 1. Prerrequisitos obligatorios antes de activar `WOMPI_ENABLED=true`
1. **Validación bancaria sandbox cerrada (`BE-WOMPI-39`)**: credenciales autorizadas de Iris, verificación de `estaProductivo: false`, transacción real, webhook real y formato real de comprobante.
2. **Almacenamiento privado S3 operativo**: bucket privado con prefijo `private/iris/wompi-receipts/{environment}/` y bloqueo de acceso anónimo por `/uploads/*`.
3. **Contrato Frontend validado**: compatibilidad confirmada con `POST /api/v1/orders/checkout`, `GET /api/v1/payments/wompi/status/:orderNumber`, `POST /api/v1/payments/wompi/retry/:orderNumber`, `GET /api/v1/orders/:id/receipt` y `GET /api/v1/orders/:id/receipt/download`.
4. **Respaldo de PostgreSQL verificado**: snapshot/dump previo y prueba de restauración en ambiente aislado antes de correr migraciones en staging/producción.

---

## 2. Respaldo y migraciones aditivas (PostgreSQL)

### Respaldo previo y prueba de restauración
```bash
# 1. Respaldo lógico comprimido previo a migraciones
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" -f "backup_pre_wompi_$(date +%Y%m%d_%H%M%S).dump"

# 2. Prueba de restauración en base temporal aislada antes de intervenir producción
pg_restore --clean --if-exists --no-owner --no-privileges -d "$RESTORE_TEST_DATABASE_URL" backup_pre_wompi_*.dump
```

### Migraciones aditivas Wompi
Ejecutar en staging y validar con `pnpm run typeorm -- migration:show` y `pnpm run migration:run`:
1. `1795900000000-AddWompiToPaymentMethodEnum.ts` (agrega `WOMPI` a `payment_method_enum`; no altera `pos-payment-method.enum.ts` ni registros históricos `CARD`).
2. `1795900001000-CreatePaymentAttemptsTable.ts` (tabla `payment_attempts`, índices y constraints).
3. `1795900002000-CreatePaymentReceiptsTable.ts` (tabla `payment_receipts`, índices y constraints).
4. `1795900003000-CreatePaymentWebhookEventsTable.ts` (tabla `payment_webhook_events`, índices y constraints).

---

## 3. Despliegue por etapas

### Etapa A — Despliegue seguro con `WOMPI_ENABLED=false`
1. Mantener `WOMPI_ENABLED=false` y `ECOMMERCE_PAY_AT_STORE_ENABLED=false` en el entorno desplegado.
2. Desplegar el backend y verificar:
   - Salud del servicio (`GET /api/v1/health` o equivalente).
   - `POST /api/v1/orders/checkout` rechaza `PaymentMethod.CARD` simulado y no aprueba tarjetas directamente.
   - Operación normal de **ERP/POS** (`POST /api/v1/pos/sales/checkout` con `CASH`, `CARD`, `TRANSFER`) y Dashboard.

### Etapa B — Activación controlada `WOMPI_ENABLED=true` (solo tras BE-WOMPI-39)
1. Configurar variables en el servidor seguro (sin versionar):
   - `WOMPI_ENABLED=true`, `WOMPI_ENV=production` (o `test` en staging)
   - `WOMPI_CLIENT_ID`, `WOMPI_CLIENT_SECRET`, `WOMPI_WEBHOOK_SECRET`, `WOMPI_EXPECTED_APP_ID`
   - `WOMPI_API_URL=https://api.wompi.sv`, `WOMPI_TOKEN_URL=https://id.wompi.sv/connect/token`
   - `WOMPI_WEBHOOK_URL=https://<api-iris>/api/v1/payments/wompi/webhook`
   - `WOMPI_REDIRECT_URL=https://<ecommerce-iris>/checkout/resultado`
   - `WOMPI_RETURN_URL=https://<ecommerce-iris>/checkout`
2. Configurar la URL del webhook en el panel/aplicativo de Wompi SV y validar recepción con firma `wompi_hash`.
3. Monitorear durante las primeras operaciones: latencia OAuth/API, intentos `UNKNOWN`, cola `payment_webhook_events` y descarga de `payment_receipts`.

---

## 4. Plan de Rollback por Feature Flag (`WOMPI_ENABLED=false`)
Si ocurre una incidencia en la pasarela o en la integración:
1. Cambiar inmediatamente `WOMPI_ENABLED=false` en la configuración del servicio y reiniciar/recargar la instancia.
2. **Garantías del rollback**:
   - **Detiene nuevos checkouts `WOMPI`** de forma inmediata y segura (`fail-closed`).
   - **No reactiva `CARD` simulado** para nuevas compras Ecommerce.
   - **No destruye datos ni migraciones** (`orders`, `payments`, `payment_attempts`, `payment_receipts`, `payment_webhook_events` permanecen intactos).
   - **Workers y conciliador continúan operando**: `WompiWebhookProcessorService`, `WompiReconciliationSchedulerService` y `WompiReceiptWorkerService` siguen procesando y cerrando de forma segura las transacciones `WOMPI` ya iniciadas antes del rollback.
