import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
} from "@/lib/backend-proxy";

export async function GET(
  request: Request,
): Promise<Response> {
  try {
    const { searchParams } = new URL(request.url);

    const backendSearchParams = new URLSearchParams();

    const allowedParams = [
      "page",
      "limit",
      "module",
      "priority",
      "status",
      "search",
      "sortBy",
      "sortOrder",
    ];

    for (const param of allowedParams) {
      const value = searchParams.get(param);

      if (value) {
        backendSearchParams.set(param, value);
      }
    }

    const queryString = backendSearchParams.toString();

    const backendUrl = getBackendUrl(
      queryString
        ? `/notifications/unread?${queryString}`
        : "/notifications/unread",
    );

    const response = await fetchBackendWithAuth(
      backendUrl,
      {
        method: "GET",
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
            : "No se pudieron cargar las notificaciones.",
      },
      { status: 500 },
    );
  }
}