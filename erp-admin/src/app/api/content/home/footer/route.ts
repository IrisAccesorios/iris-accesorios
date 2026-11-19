import { NextRequest, NextResponse } from "next/server";
import {
  fetchBackendWithAuth,
  getBackendUrl,
} from "@/lib/backend-proxy";

const BACKEND_FOOTER_PATH = "/admin/content/home/footer";

/**
 * GET /api/content/home/footer
 *
 * Proxy hacia:
 * GET /api/v1/admin/content/home/footer
 */
export async function GET() {
  try {
    const response = await fetchBackendWithAuth(
      getBackendUrl(BACKEND_FOOTER_PATH),
      {
        method: "GET",
      },
    );

    const data = await response.json();

    return NextResponse.json(data, {
      status: response.status,
    });
  } catch (error) {
    console.error(
      "Error al consultar la configuración del Footer:",
      error,
    );

    return NextResponse.json(
      {
        success: false,
        error: {
          code: "FOOTER_FETCH_ERROR",
          message:
            "No se pudo consultar la configuración del Footer",
        },
      },
      {
        status: 500,
      },
    );
  }
}

/**
 * PATCH /api/content/home/footer
 *
 * Proxy hacia:
 * PATCH /api/v1/admin/content/home/footer
 */
export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();

    const response = await fetchBackendWithAuth(
      getBackendUrl(BACKEND_FOOTER_PATH),
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    );

    const data = await response.json();

    return NextResponse.json(data, {
      status: response.status,
    });
  } catch (error) {
    console.error(
      "Error al actualizar la configuración del Footer:",
      error,
    );

    return NextResponse.json(
      {
        success: false,
        error: {
          code: "FOOTER_UPDATE_ERROR",
          message:
            "No se pudo actualizar la configuración del Footer",
        },
      },
      {
        status: 500,
      },
    );
  }
}