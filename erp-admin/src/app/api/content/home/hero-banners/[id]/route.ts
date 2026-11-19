import type { NextRequest } from "next/server";

import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";

import { getAuthToken } from "@/lib/session";

interface RouteContext {
  params: Promise<{
    id: string;
  }>;
}

const BACKEND_PATH = "/admin/content/home/hero-banners";

export async function GET(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  const token = await getAuthToken();

  if (!token) {
    return unauthorizedResponse();
  }

  const { id } = await context.params;

  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl(
        `${BACKEND_PATH}/${encodeURIComponent(id)}`,
      ),
      {
        method: "GET",
        cache: "no-store",
      },
    );

    return forwardBackendResponse(response);
  } catch (error) {
    console.error(
      "[Content BFF] Error GET hero banner:",
      error,
    );

    return Response.json(
      {
        success: false,
        error: {
          code: "CONTENT_HERO_GET_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "No se pudo consultar el Hero banner.",
        },
      },
      { status: 500 },
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  const token = await getAuthToken();

  if (!token) {
    return unauthorizedResponse();
  }

  const { id } = await context.params;

  try {
    const formData = await request.formData();

    const response = await fetchBackendWithAuth(
      getBackendUrl(
        `${BACKEND_PATH}/${encodeURIComponent(id)}`,
      ),
      {
        method: "PATCH",
        body: formData,
      },
      {
        contentType: null,
      },
    );

    return forwardBackendResponse(response);
  } catch (error) {
    console.error(
      "[Content BFF] Error PATCH hero banner:",
      error,
    );

    return Response.json(
      {
        success: false,
        error: {
          code: "CONTENT_HERO_UPDATE_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "No se pudo actualizar el Hero banner.",
        },
      },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  const token = await getAuthToken();

  if (!token) {
    return unauthorizedResponse();
  }

  const { id } = await context.params;

  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl(
        `${BACKEND_PATH}/${encodeURIComponent(id)}`,
      ),
      {
        method: "DELETE",
      },
    );

    return forwardBackendResponse(response);
  } catch (error) {
    console.error(
      "[Content BFF] Error DELETE hero banner:",
      error,
    );

    return Response.json(
      {
        success: false,
        error: {
          code: "CONTENT_HERO_DELETE_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "No se pudo eliminar el Hero banner.",
        },
      },
      { status: 500 },
    );
  }
}