# Contrato OpenAPI v1 y Cliente HTTP Resiliente: Wompi El Salvador (`BE-WOMPI-04`)

**Documento ID:** `backend/documents/WOMPI_OPENAPI_CONTRACT_V1.md`  
**Referencia Oficial Swagger JSON:** `https://api.wompi.sv/swagger/v1/swagger.json`  
**Referencia Oficial Swagger UI:** `https://api.wompi.sv/index.html`  
**Versión de API:** `v1`  
**Fecha de Revisión del Contrato:** `2026-12-15`  
**Metadato Versionado en Código:** [wompi-openapi.metadata.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/contracts/wompi-openapi.metadata.ts)  

---

## 1. Operaciones Contratadas de Wompi El Salvador

| Operación | Método y Ruta | Uso Futuro / Tarea | Validación Runtime |
| :--- | :--- | :--- | :--- |
| Consultar aplicativo | `GET /Aplicativo` | Validación operativa/ambiente (`BE-WOMPI-05`) | `validateWompiAplicativoResponse` |
| Crear enlace de pago | `POST /EnlacePago` | Generación de enlace en checkout (`BE-WOMPI-17`) | `serializeWompiCreateLinkRequest` + `validateWompiCreateLinkResponse` |
| Consultar enlace de pago | `GET /EnlacePago/{id}` | Consulta de estado / conciliación | `validateWompiGetLinkResponse` |
| Desactivar enlace de pago | `PUT /EnlacePago/{id}/desactivar` | Cancelación / reintento de enlace | `validateWompiDisableLinkResponse` |
| Consultar transacción | `GET /TransaccionCompra/{id}` | Verificación autoritativa (`BE-WOMPI-24`) | `validateWompiTransactionResponse` |
| Descargar comprobante | `GET /TransaccionCompra/{idTransaccion}/comprobante` | Comprobante bancario PDF (`BE-WOMPI-27`) | Límite de bytes + `Buffer` binario |

---

## 2. Esquemas Externos de Solicitud y Respuesta

Los DTOs externos en [wompi-external.dtos.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/contracts/wompi-external.dtos.ts) están estrictamente desacoplados del DTO público `CheckoutDto` del Ecommerce.

### 2.1 `POST /EnlacePago` (`WompiCreateLinkRequest`)
- **Campos obligatorios:**
  - `identificadorEnlaceComercio`: `string` no vacío.
  - `monto`: `number` finito `> 0` (redondeado a 2 decimales).
  - `nombreProducto`: `string` no vacío.
  - `formaPago`: objeto con los **5 booleanos exactos**:
    - `permitirTarjetaCreditoDebido`: `boolean`
    - `permitirPagoConPuntoAgricola`: `boolean`
    - `permitirPagoEnCuotasAgricola`: `boolean`
    - `permitirPagoEnBitcoin`: `boolean`
    - `permitePagoQuickPay`: `boolean`
- **Campos opcionales permitidos:** `cantidad`, `infoProducto`, `configuracion`, `vigencia`, `limitesDeUso`.
- **Blindaje de serialización:** `serializeWompiCreateLinkRequest` rechaza cualquier propiedad externa inesperada (`WOMPI_BAD_REQUEST`) tanto en raíz como en subobjetos.

### 2.2 Modelos de Respuesta
- **`WompiCreateLinkResponse` (`POST /EnlacePago`):** `idEnlace`, `urlEnlace`, `urlEnlaceLargo?`, `urlQrCodeEnlace?`, `estaProductivo` (`boolean`).
- **`WompiGetLinkResponse` (`GET /EnlacePago/{id}`):** `idEnlace`, `identificadorEnlaceComercio?`, `urlEnlace`, `monto`, `nombreProducto`, `estaProductivo`, `estaActivo?`, `fechaCreacion?`, `formaPago?`.
- **`WompiTransactionResponse` (`GET /TransaccionCompra/{id}`):** `idTransaccion`, `esReal` (`boolean`), `esAprobada` (`boolean`), `codigoAutorizacion?`, `monto` (`number`), `fechaTransaccion` (ISO fecha válida), `resultadoTransaccion`, `idEnlace?`, `identificadorEnlaceComercio?`, `idAplicativo?`, `formaPago?`, `mensajeError?`.
- **`WompiAplicativoResponse` (`GET /Aplicativo`):** `idAplicativo`, `nombre?`, `estaProductivo?`, `esProductiva?`, `estado?`.

---

## 3. Catálogo de Errores Normalizados (`WompiApiError`)

Implementado en [wompi-api.errors.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/http/wompi-api.errors.ts):

| Código Interno | HTTP | Categoría | Reintentable (`GET`) | Ambiguo (`POST`) | Descripción |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `WOMPI_BAD_REQUEST` | `400`/`422` | `CLIENT_ERROR` | `false` | `false` | Error de contrato/validación de entrada |
| `WOMPI_UNAUTHORIZED` | `401` | `AUTH_ERROR` | `false` (1 renovación auth) | `false` (1 renovación auth) | Token rechazado o inválido |
| `WOMPI_FORBIDDEN` | `403` | `AUTH_ERROR` | `false` | `false` | Permisos insuficientes en aplicativo |
| `WOMPI_NOT_FOUND` | `404` | `CLIENT_ERROR` | `false` | `false` | Recurso inexistente en Wompi |
| `WOMPI_RATE_LIMITED` | `429` | `RATE_LIMIT` | `true` (respeta `Retry-After`) | `false` | Límite de tasa excedido |
| `WOMPI_SERVER_ERROR` | `5xx` | `SERVER_ERROR` | `true` | `true` | Error de servidor Wompi (ambiguo en `POST`) |
| `WOMPI_TIMEOUT` | — | `TIMEOUT` | `true` | `true` | Expiración de `WOMPI_HTTP_TIMEOUT_MS` |
| `WOMPI_TRANSPORT_ERROR` | — | `TRANSPORT` | `true` | `true` | Fallo de red / DNS / socket |
| `WOMPI_INVALID_RESPONSE` | `2xx` | `CONTRACT` | `false` | `true` (en `POST` corrupto) | JSON malformado o esquema inválido |
| `WOMPI_RESPONSE_TOO_LARGE` | `2xx` | `CONTRACT` | `false` | `false` | Cuerpo excede `maxResponseBytes` (1 MB por defecto) |
| `WOMPI_HOST_NOT_ALLOWED` | —/`3xx` | `SECURITY` | `false` | `false` | Host fuera de allowlist o redirección `3xx` bloqueada |
| `WOMPI_DISABLED` | — | `CONFIGURATION` | `false` | `false` | `WOMPI_ENABLED=false` |

---

## 4. Controles de Seguridad y Política de Reintentos (`WompiHttpClient`)

1. **Blindaje de Destino y Bearer Token:**
   - Solo acepta rutas relativas (`/EnlacePago`, etc.) resueltas contra `WompiConfigService.getEndpoints().apiUrl`.
   - Valida `https:` y pertenencia a `WOMPI_OFFICIAL_API_HOSTS` **antes** de solicitar/adjuntar el token Bearer.
   - Ejecuta con `redirect: 'manual'` y bloquea cualquier respuesta `3xx` (`WOMPI_HOST_NOT_ALLOWED`).
2. **Lecturas `GET` vs Mutaciones `POST`:**
   - `GET`: hasta `3` intentos con backoff exponencial + *jitter* ante `429`, `5xx`, `WOMPI_TIMEOUT` y `WOMPI_TRANSPORT_ERROR`, respetando `Retry-After` (segundos o HTTP-date, acotado a `15000ms`).
   - `POST`: **nunca reintenta automáticamente** ante timeout, error de red, `429` ni `5xx`; marca `ambiguous: true` para evitar enlaces duplicados. Ante un `401` explícito (rechazado previo a la ejecución de negocio), realiza como máximo **una** renovación controlada de token vía `WompiAuthService.refreshAfterUnauthorized`.
3. **Límites y Sanitización de Logs:**
   - Verifica `Content-Length` y el tamaño real en bytes del buffer antes de `JSON.parse`.
   - Toda salida de log pasa por [wompi-log-sanitizer.util.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/http/wompi-log-sanitizer.util.ts), redactando `Authorization`, `Bearer ...`, `access_token`, `client_secret`, `wompi_hash`, correos, teléfonos, DUI, nombres de cliente, PAN y CVV.
