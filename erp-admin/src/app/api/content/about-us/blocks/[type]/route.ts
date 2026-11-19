import type { NextRequest } from "next/server";
import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";
import { getAuthToken } from "@/lib/session";

interface RouteContext {
  params: Promise<{ type: string }>;
}

export async function PATCH(request: NextRequest, context: RouteContext): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();
  const { type } = await context.params;
  if (!["HISTORY", "MISSION", "VISION"].includes(type)) {
    return Response.json({ message: "Bloque de Sobre nosotros inválido." }, { status: 400 });
  }
  try {
    const form = await request.formData();
    const response = await fetchBackendWithAuth(
      getBackendUrl(`/admin/content/about-us/blocks/${type}`),
      { method: "PATCH", body: form },
      { contentType: null },
    );
    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudo guardar este bloque de Sobre nosotros. Intenta de nuevo." },
      { status: 503 },
    );
  }
}
