# Flujo OAuth 2.0 y Procedimiento de Rotación de Credenciales: Wompi El Salvador (`BE-WOMPI-03`)

**Documento ID:** `backend/documents/WOMPI_OAUTH_AND_CREDENTIAL_ROTATION.md`  
**Implementación:** [wompi-auth.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/auth/wompi-auth.service.ts), [wompi-auth.errors.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/auth/wompi-auth.errors.ts), [wompi-auth.types.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/auth/wompi-auth.types.ts)  

---

## 1. Arquitectura del Cliente OAuth 2.0 (`WompiAuthService`)

`WompiAuthService` encapsula la obtención, validación, caché en memoria y renovación segura del `access_token` OAuth 2.0 (`client_credentials`) contra `WOMPI_TOKEN_URL` (por defecto `https://id.wompi.sv/connect/token`) utilizando `fetch` nativo de Node.js 24+ sin dependencias HTTP externas.

### Puertos Inyectables de Prueba y Producción
- `WOMPI_AUTH_HTTP_CLIENT` (opcional): en producción usa `fetch` nativo; en pruebas acepta un cliente mock determinista.
- `WOMPI_AUTH_CLOCK` (opcional): en producción usa `Date.now()`; en pruebas acepta un reloj controlado para simular expiración y márgenes de renovación.
- `WOMPI_AUTH_OPTIONS` (opcional): permite ajustar `refreshMarginSeconds` (default `60s`), `audience` y `scope`.

---

## 2. Contrato de Solicitud y Validación de Respuesta

### Solicitud HTTP (`POST`)
- **URL:** `WompiConfigService.getEndpoints().tokenUrl` (`https://id.wompi.sv/connect/token`, sin query string).
- **Método:** `POST` (nunca `GET`).
- **Cabeceras:**
  - `Content-Type: application/x-www-form-urlencoded`
  - `Accept: application/json`
- **Cuerpo (`URLSearchParams`):**
  - `grant_type=client_credentials`
  - `client_id=<WOMPI_CLIENT_ID>`
  - `client_secret=<WOMPI_CLIENT_SECRET>`
  - `audience=wompi_api`
  - `scope=wompi_api` *(centralizado en `WOMPI_OAUTH_CONSTANTS` para verificación final en `BE-WOMPI-39`)*
- **Timeout:** `WOMPI_HTTP_TIMEOUT_MS` aplicado mediante `AbortController`.

### Validación Estricta de Respuesta JSON
1. Rechaza JSON malformado o no-objeto (`WOMPI_AUTH_INVALID_RESPONSE`).
2. `access_token`: `string` no vacío tras `trim()`.
3. `token_type`: `string` equivalente a `Bearer` (*case-insensitive*, normalizado a `'Bearer'`).
4. `expires_in`: número finito `> 0` interpretado en segundos.

---

## 3. Política de Caché, *Single-Flight* e Invalidación ante `401`

1. **Caché con Margen de Renovación (Safety Skew):**
   - Calcula `expiresAtMs = issuedAtMs + expires_in * 1000`.
   - Aplica un margen anticipado de `60s` por defecto (`refreshAtMs = expiresAtMs - effectiveMarginMs`). Si `expires_in <= 60s`, ajusta el margen al 20% del TTL para evitar vencimientos instantáneos o bucles.
   - Reutiliza el token cacheado mientras `clock.now() < refreshAtMs`.
2. **Concurrencia *Single-Flight*:**
   - Si N solicitudes concurrentes llaman a `getAccessToken()` sin token vigente, todas comparten una única promesa en vuelo (`inFlightTokenPromise`), ejecutando **una sola petición HTTP** al endpoint de token y limpiando la referencia en `finally`.
3. **Invalidación Controlada ante `401` (Sin Bucle Infinito):**
   - `invalidateToken(failedToken)` limpia la caché únicamente si el token fallido coincide con el token actualmente cacheado.
   - `refreshAfterUnauthorized(failedToken)` reutiliza el nuevo token si otro flujo concurrente ya renovó; en caso contrario fuerza una única renovación.
   - `executeWithBearerToken(operation)` permite **como máximo un único reintento** tras `401`; si el segundo intento vuelve a responder `401`, detiene el flujo lanzando `WompiAuthError(WOMPI_AUTH_UNAUTHORIZED_RETRY_EXHAUSTED)`.

---

## 4. Normalización de Errores y Sanitización de Secretos

| Código `WompiAuthErrorCode` | Causa | Retryable |
| :--- | :--- | :--- |
| `WOMPI_DISABLED` | Invocación con `WOMPI_ENABLED=false` | `false` |
| `WOMPI_AUTH_INVALID_CREDENTIALS` | HTTP `400`/`401`/`403` o URL inválida | `false` |
| `WOMPI_AUTH_INVALID_RESPONSE` | JSON corrupto o campos de token inválidos | `false` |
| `WOMPI_AUTH_TIMEOUT` | Expiración de `WOMPI_HTTP_TIMEOUT_MS` (`AbortError`) | `true` |
| `WOMPI_AUTH_TRANSPORT_ERROR` | Error de red / DNS / conexión | `true` |
| `WOMPI_AUTH_UNAVAILABLE` | HTTP `5xx` / `429` del servidor de identidad | `true` |
| `WOMPI_AUTH_UNAUTHORIZED_RETRY_EXHAUSTED` | Segundo `401` consecutivo tras reintento único | `false` |

Ningún mensaje de error, log ni `toJSON()` expone `client_secret`, `access_token` completo ni el cuerpo `form-urlencoded`.

---

## 5. Procedimiento Operativo de Rotación de Credenciales

1. **Generación dual en portal Wompi:** emitir el nuevo par `ClientId` / `ClientSecret` en el portal de Wompi manteniendo temporalmente activo el anterior durante la ventana de despliegue (si Wompi lo permite) o coordinando ventana de mantenimiento breve.
2. **Actualización segura en entorno:** cargar `WOMPI_CLIENT_ID` y `WOMPI_CLIENT_SECRET` actualizados en el gestor de secretos del servidor (p. ej. Render Environment Variables). Nunca almacenar secretos en el repositorio.
3. **Reinicio / Recarga controlada:**
   - **En despliegue estándar (Render / contenedor):** el reinicio del proceso crea una nueva instancia de `WompiConfigService` y `WompiAuthService` con caché vacía, emitiendo tokens con las nuevas credenciales desde la primera petición.
   - **En recarga en caliente o pruebas controladas:** invocar `wompiAuthService.clearCache()` (además, `WompiAuthService` compara la huella SHA-256 no reversible de las credenciales actuales contra `cachedToken.credentialFingerprint`, limpiando automáticamente cualquier token previo si detecta cambio de credenciales).
4. **Verificación y revocación:** confirmar autenticación exitosa en pruebas de humo y revocar las credenciales antiguas en Wompi.
