import type { NextRequest } from "next/server";

import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";

interface RouteContext {
  params: Promise<{ productId: string }>;
}

export async function GET(
  _request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  const { productId } = await context.params;
  const response = await fetchBackendWithAuth(
    getBackendUrl(`/pos/products/${encodeURIComponent(productId)}/variants`),
    { method: "GET", cache: "no-store" },
  );

  if (response.status === 401) {
    return unauthorizedResponse();
  }

  return forwardBackendResponse(response);
}
