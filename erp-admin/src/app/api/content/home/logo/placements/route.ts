import {
  fetchBackendWithAuth,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";
import { getAuthToken } from "@/lib/session";
import { forwardLogoResponse } from "@/lib/content-logo-response";

export async function GET(): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();
  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl("/admin/content/home/logo/placements"),
      { method: "GET", cache: "no-store" },
    );
    return forwardLogoResponse(response);
  } catch {
    return Response.json(
      { success: false, error: { code: "CONTENT_LOGO_PLACEMENTS_FAILED", message: "No se pudo consultar la configuración de logos." } },
      { status: 500 },
    );
  }
}
