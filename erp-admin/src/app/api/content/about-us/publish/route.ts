import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";
import { getAuthToken } from "@/lib/session";

export async function POST(): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();
  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl("/admin/content/about-us/publish"),
      { method: "POST" },
    );
    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudo publicar Sobre nosotros. Intenta de nuevo." },
      { status: 503 },
    );
  }
}
