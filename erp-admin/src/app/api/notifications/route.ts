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

    const backendParams = new URLSearchParams();

    const page = searchParams.get("page") ?? "1";
    const limit = searchParams.get("limit") ?? "10";

    backendParams.set("page", page);
    backendParams.set("limit", limit);

    const moduleFilter = searchParams.get("module");
    const priority = searchParams.get("priority");
    const status = searchParams.get("status");

    if (moduleFilter) {
      backendParams.set("module", moduleFilter);
    }

    if (priority) {
      backendParams.set("priority", priority);
    }

    if (status) {
      backendParams.set("status", status);
    }

    const response = await fetchBackendWithAuth(
      getBackendUrl(
        `/notifications?${backendParams.toString()}`,
      ),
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
      {
        status: 500,
      },
    );
  }
}

export async function POST(
  request: Request,
): Promise<Response> {
  try {
    const body: unknown = await request.json();

    const response = await fetchBackendWithAuth(
      getBackendUrl("/notifications"),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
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
            : "No se pudo crear la notificación.",
      },
      {
        status: 500,
      },
    );
  }
}