# Integración Neon Storage — Backend ERP / E-commerce

## Alcance implementado

- **Productos:** `POST /api/v1/products/upload-image` → `assets/products/<uuid>.<ext>`.
- **Facturas:** `POST /api/v1/purchases/upload-invoice` → `assets/invoices/<uuid>.<ext>`.
- **CMS (hero, logo, servicios, nosotros, multimedia):** los endpoints existentes utilizan el puerto `MEDIA_STORAGE_PORT`, ahora conectado al **S3 real** de Neon → `assets/content/...`.
- **Lectura de archivos:** `GET /uploads/<key>` y `HEAD /uploads/<key>` obtienen los bytes de Neon. Admite `Range` para PDF/video. El backend no lee ni escribe archivos en la carpeta `uploads` para operaciones normales.
- **URLs:** el backend devuelve URLs estables bajo `https://tu-backend/uploads/...`, evitando guardar en BD enlaces firmados que caducan. La lectura funciona con buckets privados. **El backend transporta los bytes desde Neon, no los guarda en disco**.

## Preparación

1. Descomprime el ZIP sobre una **copia de tu backend**. Mantén tu `.env` privado actual y la carpeta `uploads` solo si tienes archivos históricos por migrar.
2. Agrega a tu `.env` las variables del archivo `.env.neon.example`. Copia **el ID y secreto de acceso desde Neon**, no desde código fuente. El nombre de bucket del ejemplo es `assets`; verifica que exista en Neon.
3. Ajusta `APP_BASE_URL` a tu dominio público del backend (ej.: `https://api.tudominio.com`, **sin** `/api/v1` y sin barra final). En pruebas locales: `http://localhost:3000`.
4. Si el frontend está en otro origen, incluye su **origen completo, sin rutas ni barra final** en `CORS_ORIGINS` (separado por comas).
5. Instala las dependencias con `pnpm install --no-frozen-lockfile` (en entornos CI esto **actualiza** `pnpm-lock.yaml`; confirma ese archivo actualizado en el repositorio para futuros despliegues con `--frozen-lockfile`). Luego `pnpm run build`, `pnpm run start:dev`.
6. Prueba carga de PNG/JPG en productos, carga PDF en compras y carga multimedia en CMS. Abre la `imageUrl`, `invoiceUrl` o `publicUrl` retornada en un navegador; su contenido viene del bucket de Neon.

## Archivos históricos

Si ya tenías archivos locales, **el ZIP no los incluye ni los migra automáticamente**. Conserva `uploads/` en tu máquina con su contenido original y utiliza:

```bash
pnpm exec ts-node -r tsconfig-paths/register scripts/migrate-local-uploads-to-neon.ts --dry-run
pnpm exec ts-node -r tsconfig-paths/register scripts/migrate-local-uploads-to-neon.ts --apply
```

El script conserva rutas, omite objetos ya presentes en Neon y **no borra** archivos locales ni cambia valores en PostgreSQL. Si la base guarda URLs absolutas antiguas apuntando a `localhost` o a otro dominio, actualiza esas referencias por separado tras revisar la información de tu entorno. Las URL **relativas** `/uploads/...` seguirán disponibles a través del backend.

## Detalles / seguridad

- Usamos `@aws-sdk/client-s3` y `@aws-sdk/s3-request-presigner`, con `forcePathStyle: true` y credenciales privadas únicamente en el servidor.
- No se crea ningún bucket automáticamente: la credencial debe tener permisos de subida y lectura, y de eliminación si el CMS debe borrar assets.
- Se conserva el contrato de URLs y la estructura de respuestas de los endpoints existentes; no requiere migraciones SQL.
- La ruta `/uploads` es de lectura pública (compatible con el comportamiento anterior de `express.static`). Si facturas u otros archivos requieren autorización, hay que implementar una política de acceso antes de usarlos con información privada.
- El ZIP **no contiene `.env`** para no distribuir contraseñas del backend. Mantén tus variables existentes en local y configura las nuevas en tu hosting. Las credenciales proporcionadas en una conversación deben **rotarse** antes del despliegue.
- No se hicieron pruebas reales de subida/lectura contra tu bucket ni una compilación completa, porque el entorno de edición no tiene acceso al registro `pnpm` ni a tus recursos externos.
