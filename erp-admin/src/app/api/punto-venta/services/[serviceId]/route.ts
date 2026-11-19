import type { NextRequest } from "next/server";

import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";

interface RouteContext {
  params: Promise<{ serviceId: string }>;
}

async function forwardMutation(
  request: NextRequest,
  context: RouteContext,
  method: "PATCH" | "DELETE",
): Promise<Response> {
  const { serviceId } = await context.params;
  const response = await fetchBackendWithAuth(
    getBackendUrl(`/pos/services/${encodeURIComponent(serviceId)}`),
    {
      method,
      ...(method === "PATCH" ? { body: await request.text() } : {}),
    },
  );

  if (response.status === 401) {
    return unauthorizedResponse();
  }

  return forwardBackendResponse(response);
}

export function PATCH(request: NextRequest, context: RouteContext) {
  return forwardMutation(request, context, "PATCH");
}

export function DELETE(request: NextRequest, context: RouteContext) {
  return forwardMutation(request, context, "DELETE");
}
