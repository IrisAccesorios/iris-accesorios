import type { NextRequest } from "next/server";
import {
  fetchBackendWithAuth,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";
import { getAuthToken } from "@/lib/session";
import { isLogoPlacement } from "@/features/contenido/types/logo.types";
import { forwardLogoResponse } from "@/lib/content-logo-response";

interface RouteContext {
  params: Promise<{ placement: string }>;
}

function invalidPlacement(): Response {
  return Response.json(
    { success: false, error: { code: "INVALID_LOGO_PLACEMENT", message: "La ubicación del logo no es válida." } },
    { status: 400 },
  );
}

export async function GET(_request: NextRequest, context: RouteContext): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();
  const { placement } = await context.params;
  if (!isLogoPlacement(placement)) return invalidPlacement();
  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl(`/admin/content/home/logo/${placement}`),
      { method: "GET", cache: "no-store" },
    );
    return forwardLogoResponse(response);
  } catch {
    return Response.json(
      { success: false, error: { code: "CONTENT_LOGO_GET_FAILED", message: "No se pudo consultar el logo." } },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest, context: RouteContext): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();
  const { placement } = await context.params;
  if (!isLogoPlacement(placement)) return invalidPlacement();

  let input: FormData;
  try {
    input = await request.formData();
  } catch {
    return Response.json(
      { success: false, error: { code: "INVALID_LOGO_FILE", message: "Envía el archivo del logo como multipart/form-data." } },
      { status: 400 },
    );
  }
  const file = input.get("file");
  if (!(file instanceof File)) {
    return Response.json(
      { success: false, error: { code: "LOGO_FILE_REQUIRED", message: "Debes seleccionar un archivo para el logo." } },
      { status: 400 },
    );
  }
  const formData = new FormData();
  formData.append("file", file, file.name);
  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl(`/admin/content/home/logo/${placement}`),
      { method: "PATCH", body: formData },
      { contentType: null },
    );
    return forwardLogoResponse(response);
  } catch {
    return Response.json(
      { success: false, error: { code: "CONTENT_LOGO_UPDATE_FAILED", message: "No se pudo reemplazar el logo." } },
      { status: 500 },
    );
  }
}
