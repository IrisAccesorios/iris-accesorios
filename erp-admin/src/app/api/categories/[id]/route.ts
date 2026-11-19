import { NextResponse } from "next/server";

import { getAuthToken } from "@/lib/session";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function readResponseBody(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function proxyCategory(
  request: Request,
  context: RouteContext,
  method: "PATCH" | "DELETE",
): Promise<NextResponse> {
  const accessToken = await getAuthToken();
  if (!accessToken) {
    return NextResponse.json({ message: "No existe una sesión activa." }, { status: 401 });
  }

  const backendApiUrl = process.env.BACKEND_API_URL?.replace(/\/+$/, "");
  if (!backendApiUrl) {
    return NextResponse.json(
      { message: "El servicio de categorías no está configurado." },
      { status: 500 },
    );
  }

  const { id } = await context.params;
  const body = method === "PATCH" ? await request.text() : undefined;

  try {
    const response = await fetch(`${backendApiUrl}/categories/${encodeURIComponent(id)}`, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body,
      cache: "no-store",
    });
    const responseBody = await readResponseBody(response);

    if (response.status === 204) return new NextResponse(null, { status: 204 });
    return NextResponse.json(responseBody, { status: response.status });
  } catch {
    return NextResponse.json(
      { message: "No se pudo conectar con el servicio de categorías." },
      { status: 503 },
    );
  }
}

export function PATCH(request: Request, context: RouteContext) {
  return proxyCategory(request, context, "PATCH");
}

export function DELETE(request: Request, context: RouteContext) {
  return proxyCategory(request, context, "DELETE");
}
