import type { NextRequest } from "next/server";

import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";

import { getAuthToken } from "@/lib/session";

const BACKEND_PATH = "/admin/content/home/hero-banners";

export async function GET(
  request: NextRequest,
): Promise<Response> {
  const token = await getAuthToken();

  if (!token) {
    return unauthorizedResponse();
  }

  try {
    const response = await fetchBackendWithAuth(
      `${getBackendUrl(BACKEND_PATH)}${request.nextUrl.search}`,
      {
        method: "GET",
        cache: "no-store",
      },
    );

    return forwardBackendResponse(response);
  } catch (error) {
    console.error(
      "[Content BFF] Error GET hero banners:",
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
              : "No se pudieron consultar los Hero banners.",
        },
      },
      { status: 500 },
    );
  }
}

export async function POST(
  request: NextRequest,
): Promise<Response> {
  const token = await getAuthToken();

  if (!token) {
    return unauthorizedResponse();
  }

  try {
    const formData = await request.formData();

    const response = await fetchBackendWithAuth(
      getBackendUrl(BACKEND_PATH),
      {
        method: "POST",
        body: formData,
      },
      {
        contentType: null,
      },
    );

    return forwardBackendResponse(response);
  } catch (error) {
    console.error(
      "[Content BFF] Error POST hero banner:",
      error,
    );

    return Response.json(
      {
        success: false,
        error: {
          code: "CONTENT_HERO_CREATE_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "No se pudo crear el Hero banner.",
        },
      },
      { status: 500 },
    );
  }
}

export async function PATCH(
  request: NextRequest,
): Promise<Response> {
  const token = await getAuthToken();

  if (!token) {
    return unauthorizedResponse();
  }

  try {
    const body = await request.text();

    const response = await fetchBackendWithAuth(
      getBackendUrl(`${BACKEND_PATH}/reorder`),
      {
        method: "PATCH",
        body,
      },
      {
        contentType: "application/json",
      },
    );

    return forwardBackendResponse(response);
  } catch (error) {
    console.error(
      "[Content BFF] Error PATCH hero reorder:",
      error,
    );

    return Response.json(
      {
        success: false,
        error: {
          code: "CONTENT_HERO_REORDER_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "No se pudieron reordenar los Hero banners.",
        },
      },
      { status: 500 },
    );
  }
}
