# Webhook Wompi El Salvador — Configuración Operativa (BE-WOMPI-21)

## URL pública del webhook
- Ruta bajo prefijo global (`API_PREFIX=api/v1`):
  `POST https://<DOMINIO_BACKEND_IRIS>/api/v1/payments/wompi/webhook`
- Variable de entorno asociada: `WOMPI_WEBHOOK_URL`

## Requisitos de solicitud HTTP
- **Acceso:** Público servidor-a-servidor (sin JWT ni dependencia de CORS de navegador).
- **Content-Type:** `application/json` (rechaza otros formatos con `415 Unsupported Media Type`).
- **Encabezado de firma:** `wompi_hash` obligatorio y no vacío (case-insensitive; rechazado con `401 Unauthorized` antes de persistir si falta).
- **Tamaño máximo:** Configurable vía `WOMPI_WEBHOOK_MAX_BODY_BYTES` (por defecto `262144` bytes / `256 KB`; excederlo devuelve `413 Payload Too Large`).
- **Durabilidad:** El evento se persiste en `payment_webhook_events` antes de responder `200 OK`. Si la persistencia falla, responde `500 Internal Server Error` para habilitar reintento automático de Wompi.

## Configuración comercial en Wompi
- Registrar exactamente la URL `WOMPI_WEBHOOK_URL` en el aplicativo de Wompi El Salvador (Sandbox y Producción por separado).
- Configurar `WOMPI_WEBHOOK_SECRET` únicamente en variables de entorno seguras del servidor (nunca en código ni repositorios).
