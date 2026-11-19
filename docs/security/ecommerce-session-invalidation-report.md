# Reporte de Seguridad: Invalidación Inmediata de Sesiones, Credential Version y Controles Anti-Abuso (E-Commerce)

**Caso Técnico:** BE-AUTH/E-08  
**Fecha:** 2026-11-13  
**Estado:** Implementado y Verificado Localmente  

---

## 1. Decisiones Arquitectónicas de Seguridad

1. **Invalidación Inmediata de Access Tokens (`cv` claim en JWT):**
   - Se incorporó la columna `credential_version` (`INT NOT NULL DEFAULT 1`) en la entidad `Customer`.
   - `CustomersService.generateAccessToken` sella el claim `cv: customer.credentialVersion` en el payload JWT.
   - `CustomerJwtStrategy.validate` verifica en cada petición protegida que `payload.cv === customer.credentialVersion`. Cualquier token emitido con una versión anterior es rechazado de inmediato con `401 Unauthorized (CREDENTIAL_VERSION_MISMATCH)`.
   - Se mantiene aislamiento total con el ERP (`User.tokenVersion` no fue modificado ni acoplado).

2. **Orden Canónico de Bloqueo Transaccional (Prevención de Deadlocks):**
   - Para prevenir interbloqueos entre transacciones concurrentes de rotación de refresh tokens (`rotateRefreshToken`) y restablecimiento de contraseña (`resetPassword`), se estableció un orden canónico estricto de adquisición de bloqueos pesimistas (`SELECT ... FOR UPDATE`):
     $$\text{Customer} \longrightarrow \text{CustomerPasswordResetChallenge} \longrightarrow \text{EcommerceAuthSession}$$
   - En `resetPassword`, se adquiere primero el bloqueo sobre `Customer`, luego sobre `CustomerPasswordResetChallenge`, y finalmente se revoca `EcommerceAuthSession`.
   - En `rotateRefreshToken`, se adquiere el bloqueo sobre `Customer` y luego sobre `EcommerceAuthSession`. Ambas operaciones viajan en la misma dirección, garantizando cero deadlocks bajo alta concurrencia.

3. **Rate Limiting Distribuible y Observabilidad sin PII:**
   - Se implementó `DistributedRateLimiterService` desacoplado con soporte para stores compartidos (`RateLimitStore`), permitiendo clustering en múltiples réplicas.
   - Las claves de cuota aplican hashing unidireccional: `HMAC-SHA256(secret, normalizedEmail)` e `ip:${ip}`, asegurando que ningún dato personal identificable (PII) se almacene en memoria, Redis o bases de datos compartidas.
   - Se emiten contadores de seguridad sin etiquetas PII: `forgotRequestsTotal`, `invalidOtpAttemptsTotal`, `lockedChallengesTotal`, `grantsIssuedTotal`, `grantsConsumedTotal`, `providerFailuresTotal`.

4. **Endurecimiento Global de Configuración:**
   - En `src/env.validation.ts`, se exige en producción que `JWT_SECRET`, `JWT_REFRESH_SECRET` y `ECOMMERCE_OTP_HMAC_SECRET` tengan al menos 32 caracteres y no coincidan con placeholders.
   - En `src/main.ts`, se configuró `trust proxy` acotado a loopback para mitigar spoofing de `X-Forwarded-For`.
   - Se fijó el límite de cuerpo JSON en `100kb` para mitigar ataques de denegación de servicio (DoS).
   - Se configuró CORS con allowlist explícita desde `CORS_ORIGINS` (nunca comodín `*` con credenciales).

---

## 2. Umbrales de Alerta Operativa

| Evento de Seguridad | Umbral de Alerta | Acción / Respuesta |
| :--- | :--- | :--- |
| Intentos fallidos de OTP | 5 intentos consecutivos | Bloqueo terminal (`status = REVOKED`) y rechazo de intentos posteriores |
| Solicitudes de reseteo | > 5 solicitudes en 15 min | HTTP 429 (`TOO_MANY_REQUESTS`) con cabecera `Retry-After` |
| Expiración de Desafío OTP | 15 minutos exactos | Marcado automático como `REVOKED` |
| Expiración de Grant Temporal | 10 minutos exactos | Marcado automático como `REVOKED` / rechazo atómico |
| Replay de Grant | 2do consumo del mismo token | Rechazo inmediato (Single-Use garantizado por base de datos) |

---

## 3. Verificación de Migración Incremental

- **Archivo:** `src/database/migrations/20261113170000-AddCredentialVersionToCustomers.ts`
- **Operación `UP`:**
  ```sql
  ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "credential_version" INT NOT NULL DEFAULT 1;
  ```
  *Resultado:* Verificado en PostgreSQL local. Columna creada exitosamente con tipo `integer`, default `1` y `NOT NULL`.
- **Operación `DOWN`:**
  ```sql
  ALTER TABLE "customers" DROP COLUMN IF EXISTS "credential_version";
  ```
  *Resultado:* Verificado en PostgreSQL local. Columna eliminada y re-aplicada sin pérdida de integridad referencial ni impacto en tablas del ERP (`users`).

---

## 4. Análisis de Riesgos Residuales

1. **Tokens emitidos antes de la migración:** Se inicializan con `credentialVersion = 1`, garantizando compatibilidad hacia atrás en clientes que ya tenían sesión abierta sin forzar re-autenticación masiva hasta que realicen un reseteo.
2. **Reincidencia de fuerza bruta:** Al aplicar límites por IP y por HMAC de correo de forma desacoplada, atacantes que roten IPs no pueden evadir el límite sobre una cuenta objetivo, y ataques distribuidos quedan mitigados por el bloqueo definitivo al quinto intento.
