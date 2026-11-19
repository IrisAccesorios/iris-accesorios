/** Administrative draft contract from the content manager. */
export const BLOCK_TYPES = {
  history: "HISTORY",
  mission: "MISSION",
  vision: "VISION",
} as const;

export type SectionId = keyof typeof BLOCK_TYPES;
export type AboutUsBlockType = (typeof BLOCK_TYPES)[SectionId];

export interface AboutUsMedia {
  id: string;
  publicUrl: string;
  widthPx: number | null;
  heightPx: number | null;
  alt: string;
}

export interface AboutUsDraftBlock {
  id: SectionId;
  text: string;
  image: AboutUsMedia | null;
  publishedText: string | null;
  publishedImage: AboutUsMedia | null;
}

type Fetcher = typeof fetch;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sectionIdForType(value: unknown): SectionId {
  const entry = Object.entries(BLOCK_TYPES).find(([, type]) => type === value);
  if (!entry) throw new Error("El servidor devolvió un bloque de Sobre nosotros desconocido.");
  return entry[0] as SectionId;
}

function readMedia(value: unknown): AboutUsMedia | null {
  if (value === null) return null;
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.publicUrl !== "string" ||
    typeof value.alt !== "string" ||
    (value.widthPx !== null && typeof value.widthPx !== "number") ||
    (value.heightPx !== null && typeof value.heightPx !== "number")
  ) {
    throw new Error("El servidor devolvió una imagen de Sobre nosotros inválida.");
  }
  return {
    id: value.id,
    publicUrl: value.publicUrl,
    widthPx: value.widthPx,
    heightPx: value.heightPx,
    alt: value.alt,
  } as AboutUsMedia;
}

export function mapAdminBlock(value: unknown): AboutUsDraftBlock {
  if (
    !isRecord(value) ||
    (value.draftText !== null && typeof value.draftText !== "string") ||
    (value.publishedText !== null && typeof value.publishedText !== "string")
  ) {
    throw new Error("El servidor devolvió un bloque de Sobre nosotros inválido.");
  }
  return {
    id: sectionIdForType(value.type),
    text: value.draftText ?? "",
    image: readMedia(value.draftImage),
    publishedText: value.publishedText,
    publishedImage: readMedia(value.publishedImage),
  } as AboutUsDraftBlock;
}

function readEnvelope(body: unknown): unknown {
  if (!isRecord(body) || body.success !== true || !isRecord(body.data)) {
    throw new Error("La respuesta de Sobre nosotros no tiene el formato esperado.");
  }
  return body.data;
}

export function mapAdminPage(body: unknown): Record<SectionId, AboutUsDraftBlock> {
  const data = readEnvelope(body);
  if (!isRecord(data) || !Array.isArray(data.blocks) || data.blocks.length !== 3) {
    throw new Error("El servidor no devolvió los tres bloques de Sobre nosotros.");
  }
  const blocks = data.blocks.map(mapAdminBlock);
  const byId = Object.fromEntries(blocks.map((block) => [block.id, block]));
  if (Object.keys(byId).length !== 3) {
    throw new Error("El servidor devolvió bloques duplicados de Sobre nosotros.");
  }
  return byId as Record<SectionId, AboutUsDraftBlock>;
}

async function readResponse(response: Response, action: "cargar" | "guardar" | "publicar"): Promise<unknown> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = isRecord(body) ? body.message : undefined;
    const detail = typeof message === "string"
      ? message
      : Array.isArray(message)
        ? message.filter((item): item is string => typeof item === "string").join(" ")
        : "";
    if (response.status === 401) throw new Error("Tu sesión venció. Inicia sesión de nuevo.");
    if (response.status === 403) throw new Error(action === "publicar"
      ? "No tienes permiso para publicar Sobre nosotros."
      : "No tienes permiso para consultar o editar Sobre nosotros.");
    if (response.status === 409 && action === "publicar") {
      throw new Error(detail || "El servidor rechazó la publicación: comprueba que los tres borradores tengan texto e imagen válidos.");
    }
    if (response.status >= 500) {
      throw new Error(action === "guardar"
        ? "El servidor no pudo guardar este bloque. Tus cambios siguen en el editor; intenta de nuevo."
        : action === "publicar"
          ? "El servidor no pudo publicar Sobre nosotros. Intenta de nuevo."
          : "El servidor no pudo cargar el borrador. Intenta de nuevo.");
    }
    throw new Error(detail || `No se pudo completar la solicitud (${response.status}).`);
  }
  return body;
}

export async function loadAboutUsDraft(fetcher: Fetcher = fetch, signal?: AbortSignal) {
  try {
    const response = await fetcher("/api/content/about-us", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
    return mapAdminPage(await readResponse(response, "cargar"));
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof TypeError) throw new Error("No se pudo conectar para cargar Sobre nosotros.");
    throw error;
  }
}

export async function saveAboutUsBlock(
  id: SectionId,
  changes: { text?: string; image?: File },
  fetcher: Fetcher = fetch,
): Promise<AboutUsDraftBlock> {
  const form = new FormData();
  if (changes.text !== undefined) form.append("text", changes.text);
  if (changes.image) form.append("image", changes.image);
  if ([...form.keys()].length === 0) throw new Error("No hay cambios en este bloque.");

  let response: Response;
  try {
    response = await fetcher(`/api/content/about-us/blocks/${BLOCK_TYPES[id]}`, {
      method: "PATCH",
      credentials: "same-origin",
      body: form,
    });
  } catch {
    throw new Error("No se pudo conectar para guardar este bloque. Intenta de nuevo.");
  }
  const block = mapAdminBlock(readEnvelope(await readResponse(response, "guardar")));
  if (block.id !== id) throw new Error("El servidor devolvió un bloque distinto al solicitado.");
  return block;
}

/** The publish endpoint confirms the operation but does not return updated blocks. */
export async function publishAboutUsDraft(fetcher: Fetcher = fetch): Promise<string> {
  let response: Response;
  try {
    response = await fetcher("/api/content/about-us/publish", {
      method: "POST",
      credentials: "same-origin",
    });
  } catch {
    throw new Error("No se pudo confirmar la publicación por un problema de conexión. Comprueba el estado antes de reintentar.");
  }
  const data = readEnvelope(await readResponse(response, "publicar"));
  if (!isRecord(data) || typeof data.message !== "string" || !data.message.trim()) {
    throw new Error("El servidor no confirmó la publicación de Sobre nosotros.");
  }
  return data.message;
}
