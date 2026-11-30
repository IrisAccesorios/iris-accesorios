# ZIP completo del backend — flujo AUTH+MAIL **solo clientes**

Entregado el código fuente completo de tu archivo RAR más integración del flujo definido en el PDF de 20 tareas. **No se importaron ni se cambiaron tablas del ERP, ni se hizo un reset de PostgreSQL.** Los nuevos endpoints son `forgot-password`, `verify-reset-code`, `reset-password` bajo `/api/v1/ecommerce/auth`.

## Primeros pasos

1. Abre `backend/` en VS Code. Mantén tu archivo `.env` **original de manera local**; no está en el ZIP por seguridad. Puedes usar `.env.example` como referencia para las 5 variables nuevas.
2. Configura `OTP_HMAC_SECRET` independiente de las claves JWT, con al menos 32 bytes aleatorios, y `ECOMMERCE_RESET_MAIL_MODE=mock` para probar sin DNS ni correos reales. Para envío real con **Mailgun** configura `ECOMMERCE_RESET_MAIL_MODE=mailgun`, `MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, `MAILGUN_REGION` (`US`, `EU` o `AU`), `MAIL_FROM` y `RESET_MAIL_TIMEOUT_MS=7000` (o `resend` + `RESEND_API_KEY` si usas Resend explícitamente).
3. Revisa `docs/ecommerce-reset/README.md` y la migración `1795200000004-AddEcommerceCustomerPasswordReset.ts`. Usa primero **Neon alpha**, respaldada. **NO** ejecutes `migration:run` si hay otras migraciones inesperadas pendientes.
4. Ejecuta instalación `pnpm install --frozen-lockfile`, `pnpm run build`, suites de Jest y después pruebas de staging.
5. Para QA y el estado verificable de cada tarea: `MATRIZ_20_TAREAS.md` y `PRUEBAS_QA_Y_OPERACION.md`.

## Condiciones importantes

El código se integró y revisó sintácticamente, pero **no hubo ejecución del backend completo ni conexión remota a Neon/Render/Resend/Azure DevOps**. Por ello las pruebas E2E, el envío real de correo, la aplicación de migraciones y el cierre formal de las tareas siguen necesitando entorno de pruebas y aprobación QA. El ZIP no trae secretos, tokens ni bases de datos.
