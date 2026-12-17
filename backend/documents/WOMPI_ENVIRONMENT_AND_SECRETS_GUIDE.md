# Guía de Configuración de Entorno y Secretos: Wompi El Salvador (`BE-WOMPI-02`)

**Documento ID:** `backend/documents/WOMPI_ENVIRONMENT_AND_SECRETS_GUIDE.md`  
**Relacionado con:** [ADR_009_Wompi_Ecommerce_Architecture_and_Channel_Limits.md](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/documents/ADR_009_Wompi_Ecommerce_Architecture_and_Channel_Limits.md), [env.validation.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/env.validation.ts), [wompi-config.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/config/wompi-config.service.ts)  

---

## 1. Propósito y Principio de Fail-Safe

Esta guía define el contrato operativo de variables de entorno, validación *fail-fast* al arranque, protección de secretos y separación de ambientes para la integración de **Wompi El Salvador** (`https://docs.wompi.sv/`) en el backend de Iris Accesorios.

**Principio fundamental:**
- Con `WOMPI_ENABLED=false` (valor por defecto), el backend arranca, compila y ejecuta pruebas **sin requerir `WOMPI_CLIENT_ID`, `WOMPI_CLIENT_SECRET`, `WOMPI_WEBHOOK_SECRET` ni URLs productivas**.
- Cuando `WOMPI_ENABLED=false`, los pagos en línea `WOMPI` quedan deshabilitados de forma segura (`WOMPI_PAYMENT_DISABLED`) y **jamás** se reactiva `PaymentMethod.CARD` ni la aprobación simulada (`HISTORICAL_PAYMENT_METHOD_DEPRECATED`).
- Cuando `WOMPI_ENABLED=true`, el arranque aplica validación estricta (*fail-fast*) y aborta el proceso si falta alguna credencial o si existe incoherencia entre ambiente, URLs o tiempos operativos.

---

## 2. Catálogo Completo de Variables de Entorno

| Variable | Tipo | Obligatoria | Valor por Defecto | Rango / Regla de Validación |
| :--- | :--- | :--- | :--- | :--- |
| `WOMPI_ENABLED` | `boolean` estricto | No | `false` | Solo acepta `"true"` o `"false"` (parsing estricto contra coerción implícita). |
| `WOMPI_ENV` | `enum` | No | `test` | Valores válidos: `test` \| `production`. Determina `estaProductivo` (`WOMPI_ENV === 'production'`). |
| `WOMPI_ALLOW_SANDBOX_IN_PROD` | `boolean` estricto | No | `false` | Solo para *staging* cuando `NODE_ENV=production` y `WOMPI_ENV=test`. Nunca habilitar en producción real. |
| `WOMPI_CLIENT_ID` | `string` | Sí si `WOMPI_ENABLED=true` | *(ninguno)* | No vacío, sin espacios ni placeholders (`tu_*`, `changeme`, `placeholder`, etc.). Sin prefijos `test_`/`sandbox_` si `WOMPI_ENV=production`. |
| `WOMPI_CLIENT_SECRET` | `string` (secreto) | Sí si `WOMPI_ENABLED=true` | *(ninguno)* | No vacío, sin defaults ni placeholders. **Nunca se imprime en logs ni errores de validación.** |
| `WOMPI_WEBHOOK_SECRET` | `string` (secreto) | Opcional en `BE-WOMPI-02` | *(ninguno)* | Si se provee, no puede usar placeholders ni marcadores de prueba en `production`. Nunca se imprime. |
| `WOMPI_API_URL` | `URL` | No | `https://api.wompi.sv` | Protocolo `https://` obligatorio, sin credenciales embebidas, sin IP, host en allowlist (`api.wompi.sv`, `sandbox.api.wompi.sv` solo en `test`). |
| `WOMPI_TOKEN_URL` | `URL` | No | `https://id.wompi.sv/connect/token` | Protocolo `https://` obligatorio, sin credenciales embebidas, sin IP, host estrictamente `id.wompi.sv`. |
| `WOMPI_WEBHOOK_URL` | `URL` | Sí si `WOMPI_ENABLED=true` | *(ninguno)* | Sin esquemas peligrosos (`javascript:`, `data:`, etc.). `https://` obligatorio en prod (`http://localhost` solo en dev local). Origen coherente con backend Iris y ruta `/payments/wompi/webhook`. |
| `WOMPI_REDIRECT_URL` | `URL` | Sí si `WOMPI_ENABLED=true` | *(ninguno)* | Misma regla de esquema; origen coherente con dominios propios de Iris (`CORS_ORIGINS`, `WOMPI_ALLOWED_RETURN_ORIGINS` o Render oficiales). |
| `WOMPI_RETURN_URL` | `URL` | Sí si `WOMPI_ENABLED=true` | *(ninguno)* | Misma regla que `WOMPI_REDIRECT_URL`. |
| `WOMPI_ALLOWED_RETURN_ORIGINS` | `string` (CSV) | No | *(vacío)* | Lista separada por comas de orígenes propios adicionales permitidos para `redirect`/`return`/`webhook`. |
| `WOMPI_RESERVATION_TTL_MINUTES` | `integer` | No | `15` | Entero en rango `[5, 120]`. Duración de reserva temporal y vigencia del enlace Wompi. |
| `WOMPI_LINK_GRACE_MINUTES` | `integer` | No | `5` | Entero en rango `[1, 60]`. Margen de conciliación antes de liberar/expirar. **Debe ser estrictamente menor a `WOMPI_RESERVATION_TTL_MINUTES`.** (Alias compatible: `WOMPI_RECONCILIATION_MARGIN_MINUTES`). |
| `WOMPI_HTTP_TIMEOUT_MS` | `integer` | No | `10000` | Entero en rango `[1000, 30000]`. Timeout de red para llamadas OAuth/API. |
| `ECOMMERCE_PAY_AT_STORE_ENABLED` | `boolean` estricto | No | `false` | Controla `PAY_AT_STORE` (solo permitido en `STORE_PICKUP`). |
| `WOMPI_ALLOW_CARD` | `boolean` estricto | No | `true` | Habilita `Tarjeta` en configuración comercial de `formaPago`. |
| `WOMPI_ALLOW_PUNTOS_AGRICOLA` | `boolean` estricto | No | `false` | Habilita `PuntosAgricola` en `formaPago`. |
| `WOMPI_ALLOW_CUOTAS_AGRICOLA` | `boolean` estricto | No | `false` | Habilita `CuotasAgricola` en `formaPago`. |
| `WOMPI_ALLOW_BITCOIN` | `boolean` estricto | No | `false` | Habilita `Bitcoin` en `formaPago`. |
| `WOMPI_ALLOW_QUICKPAY` | `boolean` estricto | No | `false` | Habilita `QuickPay` en `formaPago`. |

---

## 3. Separación de Ambientes (`test` vs. `production`)

1. **Desarrollo Local / CI (`NODE_ENV=development` o `test`):**
   - Por defecto `WOMPI_ENABLED=false` y `WOMPI_ENV=test`.
   - Para pruebas locales con sandbox real, `WOMPI_REDIRECT_URL`, `WOMPI_RETURN_URL` y `WOMPI_WEBHOOK_URL` admiten `http://localhost:<puerto>` únicamente cuando ni `NODE_ENV` ni `WOMPI_ENV` son `production`.
2. **Staging (`NODE_ENV=production`, `WOMPI_ENV=test`):**
   - Bloqueado por defecto para prevenir accidentes en producción real.
   - Solo si el entorno de staging necesita correr en modo `NODE_ENV=production` apuntando al sandbox de Wompi, debe declararse explícitamente `WOMPI_ALLOW_SANDBOX_IN_PROD=true` (y aun así `WOMPI_WEBHOOK_URL` / `WOMPI_REDIRECT_URL` / `WOMPI_RETURN_URL` deben ser `https://` en dominio propio de staging).
3. **Producción Real (`NODE_ENV=production`, `WOMPI_ENV=production`):**
   - `WOMPI_ALLOW_SANDBOX_IN_PROD` debe ser `false`.
   - Bloqueo estricto contra credenciales con marcadores `test_`, `sandbox_`, `pk_test_`, `sk_test_`, `demo_`, `mock_`, `dev_`, contra URLs `http://` o `localhost`, y contra `sandbox.api.wompi.sv`.
   - `WompiConfigService.getExpectedEstaProductivo()` retorna `true` cuando `WOMPI_ENV=production` y `false` cuando `WOMPI_ENV=test`.

---

## 4. Inmutabilidad y Protección contra Sobrescritura Externa

- `WompiConfigService` congela (`Object.freeze`) la instantánea completa al inicializar el módulo.
- Las URLs de API, token, webhook, redirect y retorno provienen **exclusivamente de variables de entorno**; ningún endpoint REST, DTO, cabecera HTTP o parámetro de consulta puede sobrescribirlas.
- Los mensajes de error de `validate()` y `WompiConfigService` mencionan únicamente el nombre de la variable inválida y la regla incumplida, sin imprimir valores de `WOMPI_CLIENT_SECRET`, `WOMPI_WEBHOOK_SECRET` ni `WOMPI_CLIENT_ID`.
- `WompiConfigService.toJSON()` oculta los valores de credenciales y solo reporta banderas booleanas de presencia (`hasClientId`, `hasClientSecret`, `hasWebhookSecret`).

---

## 5. Política de Feature Flag, Fallo Seguro y Rotación de Secretos

### Política ante `WOMPI_ENABLED=false`
- Si se intenta validar o iniciar una compra con `WOMPI`, `EcommercePaymentMethodPolicy` lanza `400 WOMPI_PAYMENT_DISABLED`.
- Si se intenta usar `CARD`, lanza `400 HISTORICAL_PAYMENT_METHOD_DEPRECATED` sin importar el estado de `WOMPI_ENABLED`.
- Las órdenes históricas en PostgreSQL con `CARD` siguen siendo legibles en modo solo lectura (`toReadOnlyOrderPaymentView`).

### Rotación de Secretos
1. Generar nuevas credenciales desde el portal administrativo de Wompi El Salvador (`ClientId`, `ClientSecret`, y secreto HMAC de webhook).
2. Actualizar `WOMPI_CLIENT_ID`, `WOMPI_CLIENT_SECRET` y `WOMPI_WEBHOOK_SECRET` en el gestor de secretos del proveedor de despliegue (p. ej. Render Environment Groups / Secret Files). Nunca guardar secretos en el repositorio ni en `.env.example`.
3. Reiniciar la instancia para recargar la instantánea inmutable de `WompiConfigService` y verificar el arranque sin errores de validación.
4. Revocar las credenciales anteriores en el portal de Wompi tras confirmar operación normal.

---

## 6. Pasos de Activación al Recibir las Credenciales de Iris

1. Verificar que los módulos de tareas posteriores (`BE-WOMPI-03` a `BE-WOMPI-13`) estén desplegados según corresponda.
2. Configurar en el entorno del servidor (Render / `.env` local no versionado):
   - `WOMPI_ENV=test` (primero en ambiente de pruebas) o `WOMPI_ENV=production` (en producción).
   - `WOMPI_CLIENT_ID=<valor_provisto_por_iris>`
   - `WOMPI_CLIENT_SECRET=<secreto_provisto_por_iris>`
   - `WOMPI_WEBHOOK_SECRET=<secreto_webhook_si_aplica>`
   - `WOMPI_API_URL=https://api.wompi.sv`
   - `WOMPI_TOKEN_URL=https://id.wompi.sv/connect/token`
   - `WOMPI_WEBHOOK_URL=https://<dominio-backend-iris>/api/v1/payments/wompi/webhook`
   - `WOMPI_REDIRECT_URL=https://<dominio-frontend-iris>/checkout/resultado`
   - `WOMPI_RETURN_URL=https://<dominio-frontend-iris>/checkout`
   - Confirmar `ECOMMERCE_PAY_AT_STORE_ENABLED` y banderas `WOMPI_ALLOW_*` aprobadas por Iris.
3. Cambiar `WOMPI_ENABLED=true` y reiniciar el backend.
4. Confirmar en el log de arranque que `validate()` y `WompiConfigService` inicializan sin excepciones y que `GET /api/v1/docs` o las pruebas de humo responden correctamente.
