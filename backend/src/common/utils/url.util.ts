export class UrlUtil {
  /**
   * Obtiene el dominio/base URL configurado del backend desde las variables de entorno,
   * utilizando APP_BASE_URL, HOST o fallback a http://localhost:3000 sin barra final.
   */
  static getBaseUrl(): string {
    // Render proporciona estas variables automáticamente incluso cuando APP_BASE_URL está vacío.
    const renderHostname = process.env.RENDER_EXTERNAL_HOSTNAME?.trim();
    const raw =
      process.env.APP_BASE_URL?.trim() ||
      process.env.APP_URL?.trim() ||
      process.env.RENDER_EXTERNAL_URL?.trim() ||
      (renderHostname ? `https://${renderHostname}` : '') ||
      process.env.HOST?.trim() ||
      'http://localhost:3000';
    // /uploads se sirve desde la raíz del backend, nunca desde /api/v1.
    // Acepta configuraciones APP_BASE_URL con /api/v1 sin generar URLs rotas.
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // Mantener compatibilidad con valores HOST sin formato de URL.
    }
    return raw.replace(/\/+$/, '');
  }

  /**
   * Transforma una ruta relativa de imagen o URL en una URL absoluta resoluble.
   * Ejemplos:
   *  - '/uploads/products/img1.webp' => 'http://localhost:3000/uploads/products/img1.webp'
   *  - 'https://cdn.example.com/img1.webp' => 'https://cdn.example.com/img1.webp'
   */
  static resolveImageUrl(url: string | null | undefined): string | null {
    if (!url) return null;
    const value = url.trim();
    if (!value) return null;

    // Las URLs /uploads guardadas antes del despliegue pueden apuntar a localhost
    // o a un dominio antiguo. Se corrigen al responder, sin modificar PostgreSQL.
    if (value.startsWith('http://') || value.startsWith('https://')) {
      try {
        const parsed = new URL(value);
        if (/^\/uploads\/(?:content|products|invoices)\//.test(parsed.pathname)) {
          return `${UrlUtil.getBaseUrl()}${parsed.pathname}${parsed.search}`;
        }
      } catch {
        return value;
      }
      // URLs de terceros y CDN no administrados por el backend se conservan.
      return value;
    }

    const cleanPath = value.startsWith('/') ? value : `/${value}`;
    return `${UrlUtil.getBaseUrl()}${cleanPath}`;
  }
}
