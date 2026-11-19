import { getBackendUrl } from "@/lib/backend-proxy";
import { forwardLogoResponse } from "@/lib/content-logo-response";

export async function GET(): Promise<Response> {
  try {
    const backendUrl = getBackendUrl("/public/content/home/logo/erp");
    const response = await fetch(backendUrl, {
      method: "GET",
      cache: "no-store",
      credentials: "omit",
      headers: { Accept: "application/json" },
    });
    return forwardLogoResponse(response);
  } catch {
    return Response.json(
      { success: false, error: { message: "No se pudo consultar el logo público del ERP." } },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
