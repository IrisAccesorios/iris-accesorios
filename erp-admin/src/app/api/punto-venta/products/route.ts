import type { NextRequest } from "next/server";

import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";

export async function GET(request: NextRequest): Promise<Response> {
  const response = await fetchBackendWithAuth(
    `${getBackendUrl("/pos/products")}${request.nextUrl.search}`,
    { method: "GET", cache: "no-store" },
  );

  if (response.status === 401) {
    return unauthorizedResponse();
  }

  return forwardBackendResponse(response);
}
