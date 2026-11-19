import {
  mapPrivacyAdminResponse,
  toTermsPayload,
  validateTermsDocument,
  type TermsAdminDocument,
  type TermsContentPayload,
} from "./terms-api.ts";

export type PrivacyAdminDocument = TermsAdminDocument;
export type PrivacyContentPayload = TermsContentPayload;
export const toPrivacyPayload = toTermsPayload;
export const validatePrivacyDocument = validateTermsDocument;

type Fetcher = typeof fetch;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readResponse(
  response: Response,
  action: "consultar" | "guardar" | "publicar",
): Promise<unknown> {
  const body: unknown = await response.json().catch(() => null);
  if (response.ok) return body;
  if (response.status === 401) {
    throw new Error("Tu sesión terminó. Inicia sesión nuevamente para continuar.");
  }
  if (response.status === 403) {
    throw new Error("No tienes permiso para realizar esta acción en la Política de Privacidad.");
  }
  if (response.status === 404) {
    throw new Error("La Política de Privacidad todavía no está disponible. Intenta nuevamente más tarde.");
  }
  if (response.status === 400) {
    throw new Error("Hay información que necesita revisión. Comprueba los campos e intenta nuevamente.");
  }
  if (response.status === 409 && action === "publicar") {
    throw new Error("No se puede publicar todavía. Comprueba que todas las secciones estén completas.");
  }
  if (response.status >= 500) {
    throw new Error(action === "consultar"
      ? "No pudimos cargar la Política de Privacidad. Intenta nuevamente en unos momentos."
      : action === "guardar"
        ? "No pudimos guardar los cambios. Lo que escribiste sigue en el editor; puedes intentarlo nuevamente."
        : "No pudimos publicar los cambios. Tu borrador sigue guardado; puedes intentarlo nuevamente.");
  }
  throw new Error("No pudimos completar la solicitud. Intenta nuevamente.");
}

export async function loadPrivacyDraft(
  fetcher: Fetcher = fetch,
  signal?: AbortSignal,
): Promise<PrivacyAdminDocument> {
  let response: Response;
  try {
    response = await fetcher("/api/content/legal/privacy", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("No se pudo conectar para cargar la Política de Privacidad.");
  }
  return mapPrivacyAdminResponse(await readResponse(response, "consultar"));
}

export async function savePrivacyDraft(
  payload: PrivacyContentPayload,
  fetcher: Fetcher = fetch,
): Promise<PrivacyAdminDocument> {
  let response: Response;
  try {
    response = await fetcher("/api/content/legal/privacy", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("No se pudo conectar para guardar el borrador de la Política de Privacidad.");
  }
  return mapPrivacyAdminResponse(await readResponse(response, "guardar"));
}

export async function publishPrivacyDraft(fetcher: Fetcher = fetch): Promise<string> {
  let response: Response;
  try {
    response = await fetcher("/api/content/legal/privacy/publish", {
      method: "POST",
      credentials: "same-origin",
    });
  } catch {
    throw new Error("No se pudo confirmar la publicación por un problema de conexión. Comprueba el estado antes de reintentar.");
  }
  const body = await readResponse(response, "publicar");
  if (!isRecord(body) || body.success !== true || !isRecord(body.data) ||
      typeof body.data.message !== "string" || !body.data.message.trim()) {
    throw new Error("El servidor no confirmó la publicación de la Política de Privacidad.");
  }
  return body.data.message;
}
