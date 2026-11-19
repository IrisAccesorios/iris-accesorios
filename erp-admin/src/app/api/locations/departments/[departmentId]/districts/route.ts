import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
} from "@/lib/backend-proxy";

type RouteContext = {
  params: Promise<{ departmentId: string }>;
};

export async function GET(
  _request: Request,
  { params }: RouteContext,
): Promise<Response> {
  const { departmentId } = await params;

  if (!/^\d+$/.test(departmentId) || Number(departmentId) <= 0) {
    return Response.json(
      { message: "El departamento indicado no es válido." },
      { status: 400 },
    );
  }

  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl(`/locations/departments/${departmentId}/districts`),
      { method: "GET", cache: "no-store" },
    );

    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudieron consultar los distritos." },
      { status: 503 },
    );
  }
}