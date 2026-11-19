import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";
import { getAuthToken } from "@/lib/session";

export async function GET(
  _request: Request,
  context: { params: Promise<{ versionId: string }> },
): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();
  const { versionId } = await context.params;
  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl(`/admin/content/legal/versions/${encodeURIComponent(versionId)}`),
      { method: "GET", cache: "no-store" },
    );
    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudo consultar el documento histórico." },
      { status: 503 },
    );
  }
}
