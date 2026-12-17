# Almacenamiento Privado de Comprobantes Wompi (BE-WOMPI-32)

## Aislamiento y prefijo privado
- Prefijo exclusivo: `private/wompi-receipts/{environment}/{provider}/{transactionId}.{ext}`
- Nunca se mezcla con prefijos públicos (`products/`, `invoices/`, `content/`).
- El middleware público `/uploads/*` rechaza explícitamente cualquier ruta bajo `private/` con `403 Forbidden`.
- `PutObjectCommand` se ejecuta sin ACL pública, con `CacheControl: no-store` y soporte opcional de cifrado en servidor (`AWS_S3_SERVER_SIDE_ENCRYPTION=AES256`).
- En PostgreSQL (`payment_receipts`) solo se persisten `storageKey`, `mimeType`, `fileSize` y `sha256` (nunca URLs públicas ni firmadas).

## Respaldo, retención y recuperación
- **Retención:** Conservar comprobantes privados conforme a la política contable/fiscal vigente; no purgar objetos mientras exista orden/pago histórico activo.
- **Reconciliación ante fallo de DB post-subida:** Al ser `storageKey` determinista, si falla `PaymentReceiptRepository.markReady` tras subir a S3, el objeto válido se preserva en S3 y la re-ejecución verifica existencia + `SHA-256` antes de completar `markReady`.
- **Restauración:** Verificar integridad `SHA-256` contra `payment_receipts.sha256` antes de habilitar descargas tras una restauración de bucket.
