# Checklist de Seguridad Integral — Pasarela Wompi El Salvador (BE-WOMPI-35)

## 1. Límites de Confianza y Cálculo en Servidor
- **Precios, descuentos, envío, total y moneda `USD`:** Calculados exclusivamente en servidor (`OrderPricingService` y `OrdersService.checkout`). Cualquier campo de tarjeta (`card`, `pan`, `cvv`, `cardNumber`, `cardToken`, `simulateSuccess`) es rechazado en `CheckoutDto` / `assertNoForbiddenCardFields`.
- **Identidad y destinos externos:** `identificadorEnlaceComercio`, `urlWebhook`, `urlRedirect`, `urlRetorno` y `environment` provienen únicamente de `WompiConfigService` y `PaymentAttemptRepository`.
- **Protección Anti-IDOR:**
  - `GET /api/v1/payments/wompi/status/:orderNumber`
  - `POST /api/v1/payments/wompi/retry/:orderNumber`
  - `GET /api/v1/orders/:id/receipt` y `GET /api/v1/orders/:id/receipt/download`
  Exigen propiedad estricta del cliente autenticado (`order.customerId === req.user.id`) o `X-Order-Access-Token` vigente comparado con `crypto.timingSafeEqual`.
- **Rutas internas:** Reproceso de recibos (`POST /api/v1/payments/wompi/receipts/:receiptId/reprocess`), conciliación y transiciones administrativas están restringidas por `JwtAuthGuard` + `RolesGuard` (`ADMIN`/`SUPERADMIN`) y bloqueadas para órdenes `WOMPI` no aprobadas.

## 2. Seguridad de Transporte, SSRF y Firmas
- **TLS y Allowlist SSRF:** `WompiHttpClient`, `WompiAuthService` y `WompiReceiptRetrievalService` exigen `https://`, bloquean IPs privadas/literales, validan contra `WOMPI_OFFICIAL_API_HOSTS` / `WOMPI_OFFICIAL_PAYMENT_URL_HOSTS` y rechazan redirecciones (`redirect: 'manual'` / `redirect: 'error'`).
- **Validación HMAC-SHA256 de Webhook:** `POST /api/v1/payments/wompi/webhook` valida `Content-Type`, límite de bytes (`256 KB` por defecto) y `wompi_hash` con `crypto.timingSafeEqual` sobre los bytes exactos de `rawBody` **antes** de deserializar JSON o persistir en `payment_webhook_events`.
- **Validación HMAC de Redirect URL:** Usa concatenación estricta `identificadorEnlaceComercio + idTransaccion + idEnlace + monto` y nunca aprueba un pago directamente desde el navegador.

## 3. Protección de Secretos, Cero PAN/CVV y Retención
- **Cero secretos/PII en logs y respuestas:** `sanitizeWompiLogString` y `sanitizeWompiLogPayload` redactan `Bearer`, `client_secret`, `wompi_hash`, `pan`, `cvv`, correos, teléfonos y DUI. `CheckoutResponseDto` y `OrderReceiptMetadataDto` serializan por lista blanca sin exponer `storageKey` ni secretos.
- **Separación de ambientes y S3 privado:** `WompiConfigService` aísla `test` (sandbox) vs `production` (`esReal` / `estaProductivo`). Los comprobantes residen bajo `private/wompi-receipts/{env}/` bloqueados en `/uploads/*` (`403 Forbidden`).
- **Política de retención de evidencia financiera:**
  - `payment_webhook_events`: retención configurable (`WOMPI_WEBHOOK_RETENTION_DAYS`, mínimo 30 días tras procesamiento).
  - `payment_receipts` y objetos privados S3: retención contable/fiscal alineada al historial de órdenes (sin borrado automático tras fallos de BD post-subida).

## 4. Auditoría de Dependencias (`pnpm audit --prod`)
- Resultado ejecutado en `backend/`: `31` vulnerabilidades detectadas (`2 critical`, `14 high`, `13 moderate`, `2 low`) sobre `312` dependencias de producción.
- Todas corresponden a dependencias transitivas preexistentes del framework (`proxy-addr` vía `express`, `cross-spawn` vía `typeorm/glob`, `multer` vía `@nestjs/platform-express`, `semver` vía `jsonwebtoken`).
- La integración Wompi no agregó dependencias externas de terceros (usa `fetch`, `crypto` y `FormData` nativos de Node.js).
