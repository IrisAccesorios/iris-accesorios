import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
} from "@/lib/backend-proxy";

export async function PATCH(): Promise<Response> {
  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl("/notifications/read-all"),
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
            : "No se pudieron marcar todas las notificaciones como leídas.",
      },
      {
        status: 500,
      },
    );
  }
}