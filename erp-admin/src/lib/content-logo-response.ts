import { forwardBackendResponse, getBackendUrl } from "./backend-proxy";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveLogoUrl(url: string): string {
  // Conserva también las URLs firmadas del almacenamiento sin modificarlas.
  if (!url.trim() || /^[a-z][a-z\d+.-]*:/i.test(url.trim())) return url;
  try {
    return new URL(url, new URL("/", getBackendUrl("/"))).href;
  } catch {
    // Una URL inválida no convierte un PATCH confirmado en un fallo de guardado.
    return url;
  }
}

function normalizeLogoData(data: unknown): unknown {
  if (Array.isArray(data)) return data.map(normalizeLogoData);
  if (!isRecord(data)) return data;

  return {
    ...data,
    ...(typeof data.publicUrl === "string" ? { publicUrl: resolveLogoUrl(data.publicUrl) } : {}),
    ...(isRecord(data.image) ? { image: normalizeLogoData(data.image) } : {}),
    ...(isRecord(data.logo) ? { logo: normalizeLogoData(data.logo) } : {}),
  };
}

/** Resuelve solo las imágenes de logos en el servidor y conserva el contrato del backend. */
export async function forwardLogoResponse(response: Response): Promise<Response> {
  if (!response.ok || response.status === 204) return forwardBackendResponse(response);

  let body: unknown;
  try {
    body = await response.clone().json();
  } catch {
    return forwardBackendResponse(response);
  }
  if (!isRecord(body) || !("data" in body)) return forwardBackendResponse(response);

  return Response.json({ ...body, data: normalizeLogoData(body.data) }, {
    status: response.status,
    headers: {
      "Content-Type": response.headers.get("Content-Type") ?? "application/json",
      "Cache-Control": "no-store",
    },
  });
}
