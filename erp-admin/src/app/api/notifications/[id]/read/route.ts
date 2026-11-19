import type { NextRequest } from "next/server";

import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
} from "@/lib/backend-proxy";

interface RouteContext {
  params: Promise<{
    id: string;
  }>;
}

export async function PATCH(
  _request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  try {
    const { id } = await context.params;

    const response = await fetchBackendWithAuth(
      getBackendUrl(`/notifications/${id}/read`),
      {
        method: "PATCH",
        cache: "no-store",
      },
    );

    return forwardBackendResponse(response);
  } catch (error) {
    return Response.json(
      {
        message:
          error instanceof Error
            ? error.message
            : "No se pudo marcar la notificación como leída.",
      },
      { status: 500 },
    );
  }
}