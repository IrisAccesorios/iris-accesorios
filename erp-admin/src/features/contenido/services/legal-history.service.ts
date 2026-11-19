import { z } from "zod";
import { readJson } from "@/lib/http/read-json";

const blockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("PARAGRAPH"), text: z.string() }),
  z.object({ type: z.literal("BULLET_LIST"), items: z.array(z.string()) }),
  z.object({ type: z.literal("NUMBERED_LIST"), items: z.array(z.string()) }),
]);

const documentSchema = z.object({
  documentType: z.enum(["TERMS", "PRIVACY"]),
  versionId: z.string(),
  title: z.string(),
  publishedAt: z.string().nullable(),
  sections: z.array(z.object({
    heading: z.string(),
    order: z.number(),
    blocks: z.array(blockSchema),
  })),
});

export type HistoricalLegalDocument = z.infer<typeof documentSchema>;

export async function getHistoricalLegalDocument(versionId: string, signal: AbortSignal) {
  const response = await fetch(`/api/content/legal/versions/${encodeURIComponent(versionId)}`, {
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    if (response.status === 404) throw new Error("El contenido de esta versión no está disponible.");
    if (response.status === 403) throw new Error("No tienes permiso para consultar este documento.");
    if (response.status === 401) throw new Error("Tu sesión expiró. Inicia sesión nuevamente.");
    throw new Error("No se pudo cargar el documento. Intenta nuevamente.");
  }
  const result = z.object({ success: z.literal(true), data: documentSchema }).safeParse(await readJson(response));
  if (!result.success || result.data.data.versionId !== versionId) {
    throw new Error("La respuesta del documento histórico no es válida.");
  }
  return result.data.data;
}
