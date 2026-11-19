import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
} from "@/lib/backend-proxy";

export async function PATCH(
  request: Request,
): Promise<Response> {
  try {
    const body: unknown = await request.json();

    const response = await fetchBackendWithAuth(
      getBackendUrl("/notifications/read"),
      {
        method: "PATCH",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );

    return forwardBackendResponse(response);
  } catch (error) {
    return Response.json(
      {
        message:
          error instanceof Error
            ? error.message
            : "No se pudieron marcar las notificaciones seleccionadas como leídas.",
      },
      {
        status: 500,
      },
    );
  }
}