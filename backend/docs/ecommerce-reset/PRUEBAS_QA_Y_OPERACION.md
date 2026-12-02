# QA / Definición de terminado (ejecución pendiente en ambiente de pruebas)

## Preparación

- [ ] Guardar snapshot de rama Neon **alpha** y revisar `pnpm typeorm migration:show`.
- [ ] Confirmar migración nueva y `customers.credential_version` con SQL de solo lectura.
- [ ] Confirmar `ECOMMERCE_RESET_MAIL_MODE=mailgun` con `MAILGUN_REGION` (`US`/`EU`/`AU`), `MAILGUN_DOMAIN` verificado (SPF/DKIM o destinatario autorizado en sandbox), `MAILGUN_API_KEY` y `MAIL_FROM` configurados fuera del repositorio.
- [ ] Elegir un Customer de prueba activo y dos sesiones de navegador previas.

## Escenarios HTTP

- [ ] Correo inexistente, inactivo, eliminado y activo devuelve 200 indistinguible en `forgot-password` (sin contar 429 global).
- [ ] Correo HTML y texto plano con código de seis dígitos llega solo a buzón de prueba autorizado; comprobar en Gmail/Outlook si aplica.
- [ ] Emisión segundo código antes de 60s no envía; después de 60s invalida primero.
- [ ] Verificación con OTP correcto/incorrecto/expirado, ceros a la izquierda y quinto fallo.
- [ ] Dos verificaciones simultáneas del mismo OTP → máximo 1 grant.
- [ ] Grant 256 bits no permite acceso a `/me` ni cambio de perfil; TTL exacto 10:00.
- [ ] Reset con confirmación distinta, nueva contraseña débil, token inválido/reutilizado.
- [ ] Reset correcto invalida password anterior, access JWT anterior y TODOS refresh anteriores.
- [ ] Reset/reset y reset/refresh en paralelo sin sesión superviviente.
- [ ] 429 por IP/identidad compartido entre 2 procesos (mismo PostgreSQL), `Retry-After` presente.
- [ ] Simular 400, 401, 403, 404, 408, 429, 5xx, 2xx sin `id` válido y timeout en Mailgun/Resend sin imprimir OTP, correos, headers ni llaves; verificar rollback rápido a `ECOMMERCE_RESET_MAIL_MODE=disabled` o proveedor previo explícito.
- [ ] Revisar no-store, filtros de error, Swagger sin secretos.

## Regresión y aislamiento

- [ ] Registro, login, refresh, logout y `/me` de cliente existente.
- [ ] Smoke de ERP por QA sin editar su código/BD.
- [ ] `pg_indexes`, `pg_constraint`, migraciones y políticas SSL staging.
- [ ] Compilación, lint focalizado, Jest, integration y E2E en PostgreSQL limpio.
- [ ] Aprobación QA / PR / Azure DevOps 20 items: **sin registrar aquí porque no hay acceso a Azure ni Neon**.

## Comportamiento esperado de regresión

Los JWT de cliente previos al despliegue continúan validándose con `ver` interpretado como 0 **mientras** `credential_version=0`. Después de un reset, `credential_version` incrementa y los JWT viejos se rechazan. Los refresh JWT se validan contra el hash almacenado de la sesión, revocado en la operación de reset.

## Criterio de go/no-go

**NO-GO** si falla compilación, una carrera permite reutilizar grant, OTP queda persistido en claro, el reset deja tokens antiguos vigentes, el proveedor no acepta el remitente/destinatario de prueba o la migración no corresponde al historial Neon. No realizar rollback destructivo de schema en producción; desactivar envío y revertir solo despliegue de aplicación si resulta necesario.
