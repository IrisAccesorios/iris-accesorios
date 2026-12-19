# Recuperación de Comprobante Oficial Wompi (BE-WOMPI-31)

## Endpoint externo
- `GET /TransaccionCompra/{idTransaccion}/comprobante` (`Authorization: Bearer <token>`)
- Invocado exclusivamente para transacciones con aprobación bancaria verificada (`PaymentStatus.APPROVED`).

## Formatos soportados y seguridad
- Respuesta binaria directa o JSON con URL `HTTPS` perteneciente a hosts oficiales de Wompi (`redirect: 'error'` para bloquear SSRF/redirecciones).
- Validación estricta de `Content-Type` + magic bytes reales:
  - `application/pdf` (`%PDF-`)
  - `image/png` (`89 50 4E 47 ...`)
  - `image/jpeg` (`FF D8 FF`)
- Rechaza `text/html`, `image/svg+xml`, archivos vacíos/truncados o mayores a `15 MB`.
- Preserva bytes originales exactos y verifica integridad `SHA-256`.
- Estado pendiente de validación contra credenciales sandbox reales en `BE-WOMPI-39`.
