# Corrección puntual: imágenes de Neon Storage en Render

## Problema encontrado en el código recibido

- La variable `APP_BASE_URL` del `.env` adjunto está vacía. El backend generaba URLs de imágenes con `http://localhost:3000`, dirección que no funciona desde el ecommerce desplegado.
- Los DTO públicos de banners y otras imágenes devolvían las URLs absolutas antiguas guardadas en PostgreSQL sin ajustarlas al dominio actual del backend.

## Cambios realizados (solo URLs de imágenes)

1. `UrlUtil.getBaseUrl()` obtiene la URL pública automáticamente desde `RENDER_EXTERNAL_URL` o `RENDER_EXTERNAL_HOSTNAME` cuando `APP_BASE_URL` no está definida, manteniendo la prioridad de una configuración explícita.
2. `UrlUtil.resolveImageUrl()` recompone las URLs antiguas de `/uploads/content/...`, `/uploads/products/...` y `/uploads/invoices/...` para usar la URL pública actual del backend. No cambia enlaces a CDNs ni otras URL externas no gestionadas por `/uploads`.
3. Los DTOs de hero banners (públicos y de administración), logos, servicios y sección Nosotros, además de los productos del ERP, devuelven las URLs de imagen ya corregidas. Los productos públicos ya usaban `UrlUtil.resolveImageUrl()` y se benefician automáticamente de la corrección.

**Sin modificaciones en:** estructura del proyecto, servicios de subida a Neon, tablas de PostgreSQL, migraciones, endpoints, contratos de las respuestas, autenticación, frontend ni reglas de negocio.

## Despliegue y comprobación

1. Integra el contenido de este ZIP en tu repositorio de backend y haz redeploy en **Render**.
2. En **Render > Backend > Environment**, comprueba que `APP_BASE_URL` sea la URL REAL del servicio backend, por ejemplo `https://<tu-backend>.onrender.com`, **sin** `/api/v1` y sin `/` final. Es recomendable configurarla expresamente. Si está vacía, la corrección usa las variables automáticas de Render.
3. Mantén las variables de acceso a Neon Storage ya configuradas en Render (`AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION` y `AWS_S3_BUCKET`). Asegúrate de que la credencial del backend puede leer del bucket configurado.
4. Consulta `GET https://<tu-backend>.onrender.com/api/v1/public/content/home/hero-banners`. Busca `data[].desktopImageUrl`, `data[].mobileImageUrl` o `data[].image.publicUrl` (el endpoint usa el envoltorio `{success: true, data: [...]}`). Las URLs deben comenzar con `https://<tu-backend>.onrender.com/uploads/`.
5. Abre una URL de imagen devuelta por la API en una pestaña privada. Debe mostrar la imagen; si devuelve 404, revisa la clave almacenada; si devuelve 502, revisa la lectura del bucket/credenciales y los logs de Render.
6. Actualiza el ecommerce con una recarga forzada del navegador si estaba mostrando resultados anteriores en caché.

**Aviso:** la dirección de backend enviada en la conversación (`https://iris-accesorios-.onrender.com/`) devolvió 404 en una consulta pública. Verifica el nombre exacto del servicio backend en Render antes de configurar `APP_BASE_URL`.

## Verificación de la entrega

- Se comprobó la sintaxis de los 10 archivos TypeScript modificados mediante el compilador TypeScript.
- Se probaron la resolución de URLs relativas y absolutas, las prioridades de variables de Render, los banners de escritorio/móvil con fallback, los logos, los servicios y las imágenes de la página Nosotros.
- No se ejecutó la compilación completa de NestJS porque el archivo de entrada no incluye `node_modules`. Ejecuta `pnpm install --frozen-lockfile` y `pnpm run build` en tu proyecto o deja que Render lo haga con tu flujo habitual.
- No hubo conexión al bucket ni acceso a los logs internos de Render: la comprobación en producción queda pendiente de desplegar este código.

**Seguridad:** se excluyó `.env` del ZIP para evitar redistribuir claves, contraseñas y credenciales privadas. Se mantienen intactos `.env.example`, el código fuente y el resto del contenido. Tu configuración del entorno de Render no se modifica.
