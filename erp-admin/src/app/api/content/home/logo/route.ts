import type { NextRequest } from "next/server";

import {
  fetchBackendWithAuth,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";

import { getAuthToken } from "@/lib/session";
import { forwardLogoResponse } from "@/lib/content-logo-response";

const BACKEND_PATH = "/admin/content/home/logo";

export async function GET(): Promise<Response> {
  const token = await getAuthToken();

  if (!token) {
    return unauthorizedResponse();
  }

  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl(BACKEND_PATH),
      {
        method: "GET",
        cache: "no-store",
      },
    );

    return forwardLogoResponse(response);
  } catch (error) {
    console.error(
      "[Content BFF] Error GET logo:",
      error,
    );

    return Response.json(
      {
        success: false,
        error: {
          code: "CONTENT_LOGO_GET_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "No se pudo consultar el Logo.",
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
    const formData = await request.formData();

    const response = await fetchBackendWithAuth(
      getBackendUrl(BACKEND_PATH),
      {
        method: "PATCH",
        body: formData,
      },
      {
        contentType: null,
      },
    );

    return forwardLogoResponse(response);
  } catch (error) {
    console.error(
      "[Content BFF] Error PATCH logo:",
      error,
    );

    return Response.json(
      {
        success: false,
        error: {
          code: "CONTENT_LOGO_UPDATE_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "No se pudo reemplazar el Logo.",
        },
      },
      { status: 500 },
    );
  }
}
