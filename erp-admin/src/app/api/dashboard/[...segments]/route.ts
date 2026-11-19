import { fetchBackendWithAuth, forwardBackendResponse, getBackendUrl } from "@/lib/backend-proxy";

const allowedEndpoints = new Set(["overview", "summary", "sales-over-time", "inventory", "top-products", "customer-retention", "sales-channels"]);

export async function GET(request: Request, context: { params: Promise<{ segments: string[] }> }): Promise<Response> {
  const { segments } = await context.params;
  const endpoint = segments.join("/");
  if (!allowedEndpoints.has(endpoint)) return Response.json({ message: "Endpoint del Dashboard no válido." }, { status: 404 });
  const query = new URL(request.url).searchParams.toString();
  try {
    const response = await fetchBackendWithAuth(getBackendUrl(`/dashboard/${endpoint}${query ? `?${query}` : ""}`), { method: "GET", cache: "no-store" });
    return forwardBackendResponse(response);
  } catch (error) {
    return Response.json({ message: error instanceof Error ? error.message : "No se pudo consultar el Dashboard." }, { status: 500 });
  }
}
