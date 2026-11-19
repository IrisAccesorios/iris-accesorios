import { API_ORIGIN } from "@/config/api";

// Los archivos subidos al CMS se sirven desde el backend, no desde Next.js.
// Esto permite recuperar imágenes guardadas antes del cambio de dominio/Render.
const BACKEND_UPLOAD_PATH = /^\/uploads\/(?:content|products|invoices)\//;

export function resolveCmsImageUrl(value: string | null | undefined): string | null {
  const source = value?.trim();
  if (!source) return null;

  try {
    const url = new URL(source, `${API_ORIGIN}/`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;

    // Las rutas /uploads del proyecto pertenecen al backend actual;
    // no utilizar localhost ni un hostname antiguo almacenado en PostgreSQL.
    if (BACKEND_UPLOAD_PATH.test(url.pathname)) {
      return `${API_ORIGIN}${url.pathname}${url.search}${url.hash}`;
    }

    // Otras URLs externas (CDN) se mantienen sin alteraciones.
    return url.href;
  } catch {
    return null;
  }
}

export function shouldDisableCmsImageOptimization(src: string): boolean {
  // En producción, next/image intenta descargar y optimizar la imagen desde
  // el servidor Next.js. El bucket privado de Neon se sirve a través del
  // backend (/uploads). La imagen debe cargarse directamente desde el navegador
  // para evitar errores 400/500 del optimizador y restricciones remotePatterns.
  try {
    const url = new URL(src);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
