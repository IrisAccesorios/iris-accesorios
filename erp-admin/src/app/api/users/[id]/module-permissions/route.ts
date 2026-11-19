
import { NextRequest, NextResponse } from "next/server";

import { getAuthToken } from "@/lib/session";
import { readJson as readJsonResponse } from "@/lib/http/read-json";

const BACKEND_API_URL = process.env.BACKEND_API_URL?.replace(
  /\/+$/,
  "",
);

type RouteContext = {
  params: Promise<{ id: string }>;
};

async function proxyRequest(
  request: NextRequest,
  context: RouteContext,
  method: "GET" | "PUT",
) {
  const { id } = await context.params;

  if (!BACKEND_API_URL) {
    return NextResponse.json(
      { message: "La URL del backend no está configurada." },
      { status: 500 },
    );
  }

  if (!id) {
    return NextResponse.json(
      { message: "El ID del usuario es obligatorio." },
      { status: 400 },
    );
  }

  const token = await getAuthToken();

  if (!token) {
    return NextResponse.json(
      { message: "No hay una sesión activa." },
      { status: 401 },
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    let body: unknown;

    if (method === "PUT") {
      try {
        body = await request.json();
      } catch {
        return NextResponse.json(
          { message: "El cuerpo de la solicitud no es válido." },
          { status: 400 },
        );
      }

      if (
        typeof body !== "object" ||
        body === null ||
        !("modulePermissions" in body) ||
        !Array.isArray(body.modulePermissions) ||
        !body.modulePermissions.every(
          (value) => typeof value === "string",
        )
      ) {
        return NextResponse.json(
          { message: "Los permisos enviados no son válidos." },
          { status: 400 },
        );
      }
    }

    const response = await fetch(
      `${BACKEND_API_URL}/users/${encodeURIComponent(id)}/module-permissions`,
      {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...(method === "PUT"
            ? { "Content-Type": "application/json" }
            : {}),
        },
        ...(method === "PUT"
          ? { body: JSON.stringify(body) }
          : {}),
        cache: "no-store",
        signal: controller.signal,
      },
    );

    const responseBody = await readJsonResponse(response);

    return NextResponse.json(responseBody, {
      status: response.status,
    });
  } catch {
    return NextResponse.json(
      { message: "No fue posible conectar con el backend." },
      { status: 502 },
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  return proxyRequest(request, context, "GET");
}

export async function PUT(
  request: NextRequest,
  context: RouteContext,
) {
  return proxyRequest(request, context, "PUT");
}
