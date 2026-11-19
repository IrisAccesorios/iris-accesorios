import {
  type EditableLegalDocument,
  type LegalDocumentErrors,
  validateLegalDocument,
} from "../model/legal-document.ts";

export interface TermsAdminDocument {
  id: string;
  status: "DRAFT" | "PUBLISHED";
  publishedAt: string | null;
  draft: EditableLegalDocument;
}

export interface TermsContentPayload {
  content: {
    title?: string;
    sections: Array<{
      heading: string;
      order: number;
      blocks: Array<
        { type: "PARAGRAPH"; text: string } |
        { type: "BULLET_LIST" | "NUMBERED_LIST"; items: string[] }
      >;
    }>;
  };
}

const HTML_TAG = /<\/?[a-z][\s\S]*>/i;
type Fetcher = typeof fetch;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readEnvelope(value: unknown): Record<string, unknown> {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)) {
    throw new Error("El servidor devolvió una respuesta de Términos inválida.");
  }
  return value.data;
}

function readContent(value: unknown): EditableLegalDocument {
  if (!isRecord(value) || !Array.isArray(value.sections) ||
    (value.title != null && typeof value.title !== "string")) {
    throw new Error("El servidor devolvió un borrador de Términos inválido.");
  }
  const sections = value.sections.map((raw) => {
    if (!isRecord(raw) || typeof raw.heading !== "string" ||
      !Number.isInteger(raw.order) || !Array.isArray(raw.blocks)) {
      throw new Error("El servidor devolvió una sección de Términos inválida.");
    }
    const blocks = raw.blocks.map((block) => {
      if (!isRecord(block)) throw new Error("El servidor devolvió un bloque de Términos inválido.");
      if (block.type === "PARAGRAPH" && typeof block.text === "string") {
        return { id: crypto.randomUUID(), content: { type: "paragraph" as const, text: block.text } };
      }
      if ((block.type === "BULLET_LIST" || block.type === "NUMBERED_LIST") &&
        Array.isArray(block.items) && block.items.every((item) => typeof item === "string")) {
        return {
          id: crypto.randomUUID(),
          content: {
            type: block.type === "BULLET_LIST" ? "bulletList" as const : "numberedList" as const,
            items: [...block.items] as string[],
          },
        };
      }
      throw new Error("El servidor devolvió un bloque de Términos inválido.");
    });
    return { id: crypto.randomUUID(), title: raw.heading, order: raw.order as number, blocks };
  });
  sections.sort((a, b) => a.order - b.order);
  if (sections.some((section, index) => section.order !== index + 1)) {
    throw new Error("El servidor devolvió secciones de Términos fuera de orden.");
  }
  return {
    title: typeof value.title === "string" ? value.title : "",
    sections: sections.map((section) => ({
      id: section.id,
      title: section.title,
      blocks: section.blocks,
    })),
  };
}

function mapLegalAdminResponse(
  value: unknown,
  expectedType: "TERMS" | "PRIVACY",
  documentLabel: string,
): TermsAdminDocument {
  const data = readEnvelope(value);
  if (typeof data.id !== "string" || data.type !== expectedType ||
    (data.status !== "DRAFT" && data.status !== "PUBLISHED") ||
    (data.publishedAt !== null &&
      (typeof data.publishedAt !== "string" || Number.isNaN(Date.parse(data.publishedAt))))) {
    throw new Error(`El servidor devolvió metadatos de ${documentLabel} inválidos.`);
  }
  return {
    id: data.id,
    status: data.status,
    publishedAt: data.publishedAt,
    draft: readContent(data.draftContent),
  };
}

export function mapTermsAdminResponse(value: unknown): TermsAdminDocument {
  return mapLegalAdminResponse(value, "TERMS", "Términos");
}

export function mapPrivacyAdminResponse(value: unknown): TermsAdminDocument {
  return mapLegalAdminResponse(value, "PRIVACY", "Política de Privacidad");
}

export function toTermsPayload(document: EditableLegalDocument): TermsContentPayload {
  return {
    content: {
      ...(document.title.trim() ? { title: document.title } : {}),
      sections: document.sections.map((section, index) => ({
        heading: section.title,
        order: index + 1,
        blocks: section.blocks.map(({ content }) => content.type === "paragraph"
          ? { type: "PARAGRAPH" as const, text: content.text }
          : {
              type: content.type === "bulletList" ? "BULLET_LIST" as const : "NUMBERED_LIST" as const,
              items: [...content.items],
            }),
      })),
    },
  };
}

export function validateTermsDocument(document: EditableLegalDocument): LegalDocumentErrors {
  const errors = validateLegalDocument(document);
  if (document.title.length > 250 || HTML_TAG.test(document.title)) {
    errors.title = "El título debe tener hasta 250 caracteres y no contener etiquetas HTML.";
  }
  for (const section of document.sections) {
    const current = errors.sections[section.id] ?? { blockErrors: {} };
    if (section.title.length > 250 || HTML_TAG.test(section.title)) {
      current.title = "El título debe tener hasta 250 caracteres y no contener etiquetas HTML.";
    }
    for (const block of section.blocks) {
      const content = block.content;
      if (content.type === "paragraph") {
        if (content.text.length > 5000 || HTML_TAG.test(content.text)) {
          current.blockErrors[block.id] = "El párrafo debe tener hasta 5000 caracteres y no contener etiquetas HTML.";
        }
      } else if (content.items.length > 50 || content.items.some((item) => item.length > 1000 || HTML_TAG.test(item))) {
        current.blockErrors[block.id] = "La lista admite hasta 50 elementos de 1000 caracteres, sin etiquetas HTML.";
      }
    }
    if (current.title || current.blocks || Object.keys(current.blockErrors).length) {
      errors.sections[section.id] = current;
    }
  }
  return errors;
}

async function readResponse(response: Response, action: "consultar" | "guardar" | "publicar"): Promise<unknown> {
  const body: unknown = await response.json().catch(() => null);
  if (response.ok) return body;
  if (response.status === 401) {
    throw new Error("Tu sesión terminó. Inicia sesión nuevamente para continuar.");
  }
  if (response.status === 403) {
    throw new Error("No tienes permiso para realizar esta acción en Términos y condiciones.");
  }
  if (response.status === 404) {
    throw new Error("Términos y condiciones todavía no está disponible. Intenta nuevamente más tarde.");
  }
  if (response.status === 400) {
    throw new Error("Hay información que necesita revisión. Comprueba los campos e intenta nuevamente.");
  }
  if (response.status === 409 && action === "publicar") {
    throw new Error("No se puede publicar todavía. Comprueba que todas las secciones estén completas.");
  }
  if (response.status >= 500) {
    throw new Error(action === "consultar"
      ? "No pudimos cargar Términos y condiciones. Intenta nuevamente en unos momentos."
      : action === "guardar"
        ? "No pudimos guardar los cambios. Lo que escribiste sigue en el editor; puedes intentarlo nuevamente."
        : "No pudimos publicar los cambios. Tu borrador sigue guardado; puedes intentarlo nuevamente.");
  }
  throw new Error("No pudimos completar la solicitud. Intenta nuevamente.");
}

export async function loadTermsDraft(fetcher: Fetcher = fetch, signal?: AbortSignal): Promise<TermsAdminDocument> {
  let response: Response;
  try {
    response = await fetcher("/api/content/legal/terms", { method: "GET", credentials: "same-origin", cache: "no-store", signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("No se pudo conectar para cargar Términos.");
  }
  return mapTermsAdminResponse(await readResponse(response, "consultar"));
}

export async function saveTermsDraft(payload: TermsContentPayload, fetcher: Fetcher = fetch): Promise<TermsAdminDocument> {
  let response: Response;
  try {
    response = await fetcher("/api/content/legal/terms", {
      method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("No se pudo conectar para guardar el borrador de Términos.");
  }
  return mapTermsAdminResponse(await readResponse(response, "guardar"));
}

export async function publishTermsDraft(fetcher: Fetcher = fetch): Promise<string> {
  let response: Response;
  try {
    response = await fetcher("/api/content/legal/terms/publish", { method: "POST", credentials: "same-origin" });
  } catch {
    throw new Error("No se pudo confirmar la publicación por un problema de conexión. Comprueba el estado antes de reintentar.");
  }
  const data = readEnvelope(await readResponse(response, "publicar"));
  if (typeof data.message !== "string" || !data.message.trim()) {
    throw new Error("El servidor no confirmó la publicación de Términos.");
  }
  return data.message;
}
