import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
} from "@/lib/backend-proxy";

export async function GET(): Promise<Response> {
  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl("/locations/departments"),
      { method: "GET", cache: "no-store" },
    );

    return forwardBackendResponse(response);
  } catch {
    return Response.json(
      { message: "No se pudieron consultar los departamentos." },
      { status: 503 },
    );
  }
}