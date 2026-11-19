import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";
import { getAuthToken } from "@/lib/session";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(
  _request: Request,
  { params }: RouteContext,
): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();

  try {
    const { id } = await params;

    const response = await fetchBackendWithAuth(
      getBackendUrl(`/admin/branches/${encodeURIComponent(id)}`),
      { method: "GET", cache: "no-store" },
    );

    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudo consultar la sucursal." },
      { status: 503 },
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: RouteContext,
): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();

  try {
    const { id } = await params;
    const body = await request.text();

    const response = await fetchBackendWithAuth(
      getBackendUrl(`/admin/branches/${encodeURIComponent(id)}`),
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body,
        cache: "no-store",
      },
    );

    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudo actualizar la sucursal." },
      { status: 503 },
    );
  }
}