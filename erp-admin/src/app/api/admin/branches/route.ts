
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
      getBackendUrl("/admin/branches"),
      { method: "GET", cache: "no-store" },
    );

    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudieron consultar las sucursales." },
      { status: 503 },
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();

  try {
    const body = await request.text();

    const response = await fetchBackendWithAuth(
      getBackendUrl("/admin/branches"),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        cache: "no-store",
      },
    );

    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudo crear la sucursal." },
      { status: 503 },
    );
  }
}
