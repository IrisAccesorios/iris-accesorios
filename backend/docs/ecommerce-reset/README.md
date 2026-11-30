# Iris Accesorios · Recuperación de contraseña (SOLO e-commerce)

## Alcance exacto

Implementación integrada al backend original NestJS + TypeORM + PostgreSQL, **exclusiva de `Customer`**. No modifica `src/module/auth` (ERP), `users`, `password_reset_tokens` administrativos ni módulo Equipo. Reutiliza **sin editar** `HashService` exportado por `AuthModule`.

### Contratos disponibles

Los tres endpoints son públicos y se sirven con `API_PREFIX=api/v1`:

1. `POST /api/v1/ecommerce/auth/forgot-password` → JSON `{"email":"comprador@ejemplo.com"}`. HTTP 200 y mensaje idéntico para usuarios activos, inactivos, eliminados, inexistentes y durante cooldown. Las cuotas públicas responden 429.
2. `POST /api/v1/ecommerce/auth/verify-reset-code` → `{"email":"comprador@ejemplo.com","code":"000001"}`. HTTP 200 con `data.resetAuthorization` (token temporal opaco, no es JWT) y `data.expiresIn=600`. Código erróneo/expirado/usado: 401 genérico.
3. `POST /api/v1/ecommerce/auth/reset-password` → `{"resetAuthorization":"<token obtenido en verificación>","newPassword":"EjemploSeguro123!","confirmPassword":"EjemploSeguro123!"}`. HTTP 200 con mensaje de éxito; no emite sesión nueva. Token inválido: 401 genérico; confirmación incorrecta: 400.

La respuesta habitual es `{ "success": true, "data": ... }`. Todas las respuestas del flujo incorporan `Cache-Control: no-store`, `Pragma: no-cache`. Las contraseñas deben cumplir la **misma política que el registro actual**, incluyendo mayúscula, minúscula, número, símbolo, longitud mínima ocho y máxima cien.

### Seguridad aplicada

- OTP con `crypto.randomInt` de **seis caracteres ASCII**, HMAC-SHA256 por `challengeId` + secreto `OTP_HMAC_SECRET` independiente de JWT. Nunca se guarda ni se imprime OTP crudo.
- OTP **15 minutos** (límite estricto), **5 intentos erróneos** persistentes, **60 segundos** entre envíos al mismo cliente, un challenge abierto por comprador. Verificación exitosa inutiliza código original.
- `resetAuthorization`: `crypto.randomBytes(32)` = **256 bits**, base64url, en la base solo se guarda **SHA-256**, vigencia **10 minutos**, **uso único**.
- Reset transaccional: actualiza `customers.password_hash`, incrementa `customers.credential_version`, marca grant consumido, invalida otros desafíos y revoca únicamente `ecommerce_auth_sessions` del comprador. Rollback de todo si falla cualquiera de los pasos SQL.
- Los JWT de **clientes** llevan `ver`. `CustomerJwtStrategy` compara el valor con la columna actual para invalidar access JWT previos, sin tocar la estrategia administrativa. Login/refresh adquieren bloqueo en fila Customer para coordinarse con reset y reducir carreras. El controlador de refresh revisa de nuevo la versión tras la rotación.
- Cuotas compartidas **PostgreSQL** para IP y email pseudonimizado (HMAC): forgot 12/IP y 4/correo; verify 40/IP y 20/correo; reset 25/IP. Ventana fija 10 minutos. Todas las instancias comparten el límite. Se mantiene también el máximo de cinco fallos para cada challenge.
- No se almacena email en contadores, ni códigos, grant en claro o contraseñas en logs. Email de recuperación HTML/text plano sin URLs con token ni tracking.

### Configurar envío de OTP (mock, Mailgun o Resend)

Crear `.env` a partir de `.env.example` y conservar las demás credenciales del ambiente original localmente:

```env
ECOMMERCE_RESET_MAIL_MODE=mock
OTP_HMAC_SECRET=<secreto_aleatorio_intransferible_de_64_caracteres_o_mas>
```

Para envío real con **Mailgun** (recomendado):

```env
ECOMMERCE_RESET_MAIL_MODE=mailgun
MAILGUN_API_KEY=<clave_privada_de_mailgun>
MAILGUN_DOMAIN=<dominio_verificado_o_sandbox_mailgun>
MAILGUN_REGION=US
MAIL_FROM=Iris Accesorios <no-reply@tu-dominio.com>
RESET_MAIL_TIMEOUT_MS=7000
OTP_HMAC_SECRET=<secreto_nuevo_y_diferente_a_JWT>
```

Regiones oficiales admitidas para `MAILGUN_REGION`:
- `US` -> `https://api.mailgun.net`
- `EU` -> `https://api.eu.mailgun.net`
- `AU` -> `https://api.au.mailgun.net`

DNS y Sandbox en Mailgun:
- En dominio propio, publica y verifica los registros **SPF** (`TXT`) y **DKIM** (`TXT`) indicados por Mailgun antes de pasar a producción.
- En dominio **Sandbox**, Mailgun restringe envíos únicamente a destinatarios autorizados explícitamente en el panel.
- Si necesitas usar **Resend** explícitamente: configura `ECOMMERCE_RESET_MAIL_MODE=resend`, `RESEND_API_KEY` y `MAIL_FROM`. No existe fallback automático entre proveedores.

El adaptador usa `fetch` y `FormData` nativos de Node (sin SDKs externos ni SMTP), envía a `POST {host}/v3/{domain}/messages` con `Authorization: Basic`, `redirect: 'error'` y tracking deshabilitado (`o:tracking=no`, `o:tracking-clicks=no`, `o:tracking-opens=no`).

Clasificación de respuestas y errores:
- `2xx` con JSON válido e `id` no vacío -> `accepted: true` (`providerMessageId` truncado a máximo 120 caracteres).
- `400`, `401`, `403`, `404` -> `certainFailure: true` (`delivery_status = 'failed'`, revoca el desafío).
- `408`, `429`, `5xx`, `AbortError`/timeout, errores de red y `2xx` sin `id` válido o JSON inválido -> `certainFailure: false` (`delivery_status = 'unknown'`, sin reintentos automáticos).

### Migración segura en Neon (rama alpha/staging)

**No se realizó ninguna conexión ni cambio en tu base de datos real.** Debes crear un backup/branch de pruebas antes de ejecutar comandos. No uses `db:clean`, `db:setup`, `synchronize`, `DROP SCHEMA`, ni edites migraciones antiguas.

```bash
pnpm install --frozen-lockfile
pnpm typeorm migration:show
# Revisa la lista. Si hay otras migraciones pendientes NO ejecutes aún:
pnpm migration:run
# Tras confirmar que los pendientes corresponden al entorno previsto.
```

La migración nueva `1795200000004-AddEcommerceCustomerPasswordReset.ts` crea dos tablas de recuperación y añade exclusivamente la columna `customers.credential_version`. No altera ni borra tablas anteriores. La función `down` es solo para entornos descartables porque elimina datos temporales del reset.

Después de ejecutar puedes inspeccionar la nueva estructura con `scripts/ecommerce-password-reset-verify.sql` en el SQL Editor de Neon. **No ejecutes** la migración contra `production` hasta validar compilación, seguridad, concurrencia y QA en staging. Si en `migration:show` figuran migraciones antiguas pendientes, hay que reconciliar el histórico antes de continuar, no reiniciar la base de datos.

### Arranque y QA local

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm test -- --runInBand --testPathPattern=password-reset
pnpm run start:dev
```

En Jest 30, si `--testPathPattern` cambia, utiliza `--testPathPatterns=password-reset` o `pnpm test -- --runInBand password-reset`.

Swagger: `/api/v1/docs` → `Ecommerce Auth`. Usa SOLO un `Customer` **de pruebas**. Verifica que registro/login/refresh/logout de clientes continúan funcionales y que ERP no ha cambiado. Para automatizar concurrencia y probar migración up/down hacen falta PostgreSQL descartable y dependencias instaladas.

### Operación

- El frontend debe mantener `resetAuthorization` **solo en memoria**, nunca en URL, localStorage ni telemetría. Borrar tras éxito o expiración y solicitar login de nuevo.
- Si falla el proveedor (Mailgun o Resend), definir `ECOMMERCE_RESET_MAIL_MODE=disabled` (o cambiar explícitamente al otro modo soportado) en el ambiente, reiniciar despliegue y diagnosticar claves, dominio/región, DNS SPF/DKIM, remitente, cuota o destinatarios autorizados. No afecta login existente ni sesiones del ERP.
- Revisar métricas categóricas en logs (sin PII, correos, OTP ni secretos): `customer_reset_provider_accepted`, `customer_reset_provider_failed`, `customer_reset_provider_unconfirmed`, `customer_reset_provider_failure`, `customer_reset_provider_unavailable`, `customer_reset_otp_verified`, `customer_reset_completed`.
- Para purgar solo filas temporales antiguas, SQL manual opcional `scripts/ecommerce-password-reset-cleanup.sql` después de backup.
- Si se rota `OTP_HMAC_SECRET`, los OTP que no hayan vencido (máximo 15 min) dejarán de verificarse. No reusar claves JWT como HMAC.
- Detrás de Render debe configurarse `trust proxy` únicamente para saltos confiables si se quiere rate limit individual por IP; por defecto Express puede identificar el proxy como IP compartida. No confiar directamente en `X-Forwarded-For` de cualquier origen.

### Pruebas ejecutadas vs pendientes

**En este entorno:** se verificó sintaxis/transpilación de los TypeScript modificados y el perímetro de archivos. **No se ejecutó** `pnpm install`, compilación completa con dependencias, pruebas Jest/E2E contra PostgreSQL, migración en Neon ni correo a destinatario real. El archivo original no incluye `node_modules` y no hay conexión a tu servicio Render/Neon/Resend. La entrega es código fuente integrado, documentación y tests preparados, **no evidencia de producción desplegada**.
