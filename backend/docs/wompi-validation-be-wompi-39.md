# Acta Técnica de Validación Bancaria — BE-WOMPI-39

**Fecha:** 2026-12-16  
**Estado:** **BLOQUEADA / NO APROBADA PARA PRODUCCIÓN** (`WOMPI_ENABLED=false` mantenido en producción)

---

## 1. Verificación de entorno y credenciales sandbox

Se verificó la presencia de variables de configuración Wompi en `backend/.env` sin exponer ni registrar valores sensibles:

- `WOMPI_ENABLED`: `null` (no habilitado)
- `WOMPI_ENV`: `null`
- `WOMPI_CLIENT_ID`: ausente (`false`)
- `WOMPI_CLIENT_SECRET`: ausente (`false`)
- `WOMPI_WEBHOOK_SECRET`: ausente (`false`)
- `WOMPI_WEBHOOK_URL`: ausente (`false`)
- `WOMPI_REDIRECT_URL`: ausente (`false`)

> No existen credenciales sandbox autorizadas de Iris Accesorios configuradas en el entorno actual, ni se utilizaron credenciales personales.

---

## 2. Estado de ejecución por paso

| Paso | Caso / Validación | Estado | Motivo / Evidencia |
|---|---|---|---|
| **1** | OAuth (`id.wompi.sv/connect/token`) y `GET /Aplicativo` (`estaProductivo: false`, capacidades reales) | **No ejecutado (Bloqueado)** | Faltan `WOMPI_CLIENT_ID` y `WOMPI_CLIENT_SECRET` sandbox autorizados de Iris |
| **2** | Creación de `POST /EnlacePago` real (`cantidadMaximaPagosExitosos: 1`, monto/cantidad fijos) y transacción de prueba en UI Wompi | **No ejecutado (Bloqueado)** | Depende de paso 1 y de interacción manual/browser con tarjeta de prueba autorizada por Wompi SV |
| **3** | Captura de webhook real `POST /api/v1/payments/wompi/webhook`, firma `wompi_hash` sobre `rawBody`, comparación con `GET /TransaccionCompra/{id}` y verificación en PostgreSQL | **No ejecutado (Bloqueado)** | Depende de paso 2, `WOMPI_WEBHOOK_SECRET` y URL pública/túnel HTTPS accesible por Wompi SV (`WOMPI_WEBHOOK_URL`) |
| **4** | Descarga de comprobante oficial real (`GET /TransaccionCompra/{id}/comprobante`), formato real (`Content-Type`, extensión) y almacenamiento privado en `PaymentReceipt` + `NeonStorageService` | **No ejecutado (Bloqueado)** | Depende de transacción aprobada real en paso 2/3 |
| **5** | Flujo real de rechazo o abandono en Wompi sandbox, conciliación/expiración y liberación segura de reservas | **No ejecutado (Bloqueado)** | Depende de credenciales sandbox y enlace real en paso 1/2 |

---

## 3. Capacidades y formato real observados en sandbox

- **Capacidades del aplicativo de pruebas:** *Pendiente de lectura real vía `GET /Aplicativo`.*
- **Formato real del comprobante Wompi:** *Pendiente de observación real vía `GET /TransaccionCompra/{id}/comprobante`.*

---

## 4. Requisitos para desbloquear BE-WOMPI-39

1. Configurar en entorno seguro de pruebas/staging (sin versionar secretos):
   - `WOMPI_ENABLED=true`
   - `WOMPI_ENV=test`
   - `WOMPI_CLIENT_ID`, `WOMPI_CLIENT_SECRET`, `WOMPI_WEBHOOK_SECRET` (credenciales sandbox autorizadas de Iris)
   - `WOMPI_WEBHOOK_URL` pública HTTPS apuntando al backend de staging/túnel
   - `WOMPI_REDIRECT_URL` y `WOMPI_RETURN_URL` de pruebas
2. Ejecutar pasos 1–5 con tarjetas de prueba autorizadas por Wompi SV en navegador y adjuntar las evidencias sanitizadas antes de autorizar `WOMPI_ENABLED=true` en producción.
