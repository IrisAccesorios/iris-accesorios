# Diseño de Persistencia y Contrato de Metadatos de `PaymentReceipt` (`BE-WOMPI-08`)

**Documento ID:** `backend/documents/BE-WOMPI-08_PaymentReceipt_Storage_and_Metadata_Contract.md`  
**Entidad:** [payment-receipt.entity.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/entities/payment-receipt.entity.ts)  
**Validadores:** [payment-receipt-metadata.validator.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/domain/payment-receipt-metadata.validator.ts)  
**Repositorio:** [payment-receipt.repository.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/repositories/payment-receipt.repository.ts)  
**Migración:** [1795900002000-CreatePaymentReceiptsTable.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/database/migrations/1795900002000-CreatePaymentReceiptsTable.ts)

---

## 1. Decisión Arquitectónica Oficial: Metadatos en PostgreSQL + Binario Privado en S3

1. **Separación de responsabilidades:**
   - **PostgreSQL (`public.payment_receipts`)** almacena identidad transaccional, importes confirmados, trazabilidad temporal, integridad criptográfica (`sha256`) y cola de recuperación.
   - **Neon Storage (S3 privado)** almacena el archivo binario original inmutable descargado desde `GET /TransaccionCompra/{id}/comprobante` bajo el prefijo privado `private/wompi-receipts/<env>/<transactionId>.<ext>`.
2. **Prohibición de URLs firmadas en base de datos:**
   - Las URLs pre-firmadas de S3 caducan y contienen parámetros de firma (`X-Amz-Signature`, `Signature=`). Persistirlas compromete disponibilidad y seguridad.
   - `storage_key` admite exclusivamente claves privadas relativas; los enlaces temporales o streams autenticados se generan bajo demanda en tiempo de lectura (`BE-WOMPI-34`).
3. **Naturaleza legal / fiscal:**
   - El archivo almacenado corresponde al **comprobante bancario / electrónico de pago emitido por Wompi El Salvador**. **No sustituye una factura fiscal ni un Documento Tributario Electrónico (DTE).**
4. **Agnóstico al formato binario:**
   - Sin clave API activa aún no se observa el binario real de Wompi SV, por lo que `PaymentReceipt` acepta cualquier formato binario legítimo (`application/pdf`, `image/png`, `image/jpeg`, `application/octet-stream`, etc.) validado mediante MIME estricto, tamaño acotado y hash `sha256`.

---

## 2. Contrato de Metadatos, Rangos y Validaciones

| Campo | Columna BD | Reglas y Rango |
| :--- | :--- | :--- |
| `provider` / `transactionId` | `provider`, `transaction_id` | `UNIQUE (provider, transaction_id)`, `btrim(transaction_id) <> ''`, máx. 255 chars. |
| `amount` / `currency` | `amount`, `currency` | `numeric(12,2) > 0`, `currency = 'USD'`. Comparación exacta por centavos contra `Payment.amount` (rechaza discrepancia >= `0.01 USD`). |
| `issuedAt` | `issued_at` (`timestamptz`) | Fecha/hora **bancaria** de emisión reportada por Wompi. |
| `storedAt` | `stored_at` (`timestamptz`) | Fecha/hora en que el binario se guardó en S3 privado. |
| `storageKey` | `storage_key` (`varchar(512)`) | Prefijo obligatorio `private/wompi-receipts/`, sin `http(s)://`, sin `?`/`#`/`\`, sin `..` ni firmas `X-Amz-*`. |
| `mimeType` | `mime_type` (`varchar(120)`) | Formato estricto `tipo/subtipo`; rechaza `text/html`, `application/xhtml+xml`, JS y SVG (prevención de páginas HTML de error o XSS). |
| `fileSize` | `file_size` (`integer`) | Entero positivo entre `1` y `15,728,640` bytes (`15 MB`). |
| `sha256` | `sha256` (`varchar(64)`) | Hexadecimal exacto de 64 caracteres (`/^[a-f0-9]{64}$/`). |
| `status` | `status` (`PENDING`, `READY`, `FAILED`) | `READY` bloqueado por `CHK_payment_receipts_ready_requires_file` y dominio si falta cualquier metadato de archivo o `stored_at`. |
| `lastError` | `last_error` (`varchar(500)`) | Sanitizado vía `wompi-log-sanitizer.util.ts` + redacción de URLs firmadas. |

---

## 3. Integridad Referencial (`ON DELETE RESTRICT`)

Todas las llaves externas de `payment_receipts` utilizan **`ON DELETE RESTRICT`** (`FK_payment_receipts_payment_id`, `FK_payment_receipts_order_id`, `FK_payment_receipts_payment_attempt_id`):
- Eliminar una fila de `orders`, `payments` o `payment_attempts` falla a nivel de PostgreSQL si existe un comprobante asociado, impidiendo el borrado accidental de evidencia financiera y contable.
- Además, `PaymentReceiptRepository.createPendingReceipt` valida en dominio que `payment.orderId === input.orderId` y que, si se envía `paymentAttemptId`, pertenezca exactamente al mismo `paymentId`.

---

## 4. Diseño de Contingencia `BYTEA` (Solo si Iris exige contenido binario en PostgreSQL)

> [!NOTE]
> Este diseño **NO está implementado** en las migraciones actuales porque la decisión arquitectónica oficial es almacenamiento privado en S3 (`NeonStorageService`). Se documenta únicamente como plan de contingencia si la gerencia de Iris exige guardar los bytes dentro de PostgreSQL.

- **Tabla separada (para no penalizar consultas operativas ni índices de `payment_receipts`):**
  ```sql
  CREATE TABLE "public"."payment_receipt_blobs" (
    "receipt_id" uuid PRIMARY KEY
      REFERENCES "public"."payment_receipts"("id") ON DELETE RESTRICT,
    "content" bytea NOT NULL,
    "byte_length" integer NOT NULL CHECK ("byte_length" > 0 AND "byte_length" <= 5242880),
    "sha256" character varying(64) NOT NULL,
    "created_at" timestamp with time zone NOT NULL DEFAULT now()
  );
  ```
- **Restricciones e impacto operativo:**
  - Acotar tamaño máximo por comprobante a **5 MB** (`5,242,880` bytes) para controlar crecimiento TOAST, ancho de WAL en replicación y tiempos de `pg_dump`/backups.
  - Verificar `sha256 = encode(digest(content, 'sha256'), 'hex')` antes de confirmar el alta.
  - Mantener `ON DELETE RESTRICT` para preservar la regla de no eliminación de evidencia.
