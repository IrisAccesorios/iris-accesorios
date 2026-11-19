import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
} from "@/lib/backend-proxy";

export async function GET(): Promise<Response> {
  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl("/notifications/unread/count"),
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
            : "No se pudo obtener el contador de notificaciones.",
      },
      { status: 500 },
    );
  }
}