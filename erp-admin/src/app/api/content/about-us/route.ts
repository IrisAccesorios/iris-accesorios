import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";
import { getAuthToken } from "@/lib/session";

export async function GET(): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();
  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl("/admin/content/about-us"),
      { method: "GET", cache: "no-store" },
    );
    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudo consultar el borrador de Sobre nosotros." },
      { status: 503 },
    );
  }
}
