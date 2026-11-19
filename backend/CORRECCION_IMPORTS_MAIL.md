# Corrección de importaciones faltantes (Auth y Users)

## Problema resuelto

Se corrigieron los cuatro `TS2307` que apuntaban a los módulos inexistentes
`../mail/mail.module` y `../mail/services/mail.service`.

## Archivos agregados

- `src/module/mail/mail.module.ts`: módulo de compatibilidad sin proveedores de envío.
- `src/module/mail/services/mail.service.ts`: contrato del servicio opcional,
  mantenido también para los mocks de las pruebas actuales.

## Alcance y comportamiento

- Sin cambios en el código existente de Auth ni Users.
- **No se habilitan correos para el ERP**. Los constructores existentes usan
  `@Optional()` y no reciben MailService porque no hay proveedor registrado.
- **No se modifica el restablecimiento de contraseña del e-commerce**:
  conserva `src/module/customers/password-reset/password-reset-mail.service.ts`
  y su modo de envío configurado por `ECOMMERCE_RESET_MAIL_MODE`.
- No se tocan entidades, migraciones, base de datos ni contratos de endpoints.

## Para verificar en tu equipo

Desde la carpeta `backend`:

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm run start:dev
```

La compilación completa debe realizarse con las dependencias instaladas; en
el entorno utilizado para generar este ZIP no se pudieron descargar.

> **Seguridad:** el ZIP omite `.env` para no compartir credenciales reales.
> Reutiliza tu archivo `.env` original en la carpeta `backend`.
