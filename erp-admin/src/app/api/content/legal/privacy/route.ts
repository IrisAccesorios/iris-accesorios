import type { NextRequest } from "next/server";
import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";
import { getAuthToken } from "@/lib/session";

const BACKEND_PATH = "/admin/content/legal/privacy";

export async function GET(): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();
  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl(BACKEND_PATH),
      { method: "GET", cache: "no-store" },
    );
    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudo consultar la Política de Privacidad." },
      { status: 503 },
    );
  }
}

export async function PATCH(request: NextRequest): Promise<Response> {
  if (!(await getAuthToken())) return unauthorizedResponse();
  try {
    const body: unknown = await request.json();
    const response = await fetchBackendWithAuth(
      getBackendUrl(BACKEND_PATH),
      { method: "PATCH", body: JSON.stringify(body) },
    );
    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudo guardar el borrador de la Política de Privacidad." },
      { status: 503 },
    );
  }
}
