
import { NextResponse } from "next/server";

import { getAuthToken } from "@/lib/session";
import { readJson as readJsonResponse } from "@/lib/http/read-json";

const BACKEND_REQUEST_TIMEOUT_MS = 10_000;

export async function GET() {
  const backendApiUrl =
    process.env.BACKEND_API_URL?.replace(/\/+$/, "");

  // Validar configuración del backend
  if (!backendApiUrl) {
    return NextResponse.json(
      {
        message: "La URL del backend no está configurada.",
      },
      { status: 500 },
    );
  }

  // Obtener token de autenticación
  const accessToken = await getAuthToken();

  if (!accessToken) {
    return NextResponse.json(
      {
        message: "No existe una sesión activa.",
      },
      { status: 401 },
    );
  }

  // Configurar tiempo máximo de espera
  const controller = new AbortController();

  const timeoutId = setTimeout(() => {
    controller.abort();
  }, BACKEND_REQUEST_TIMEOUT_MS);

  try {
    // Consultar catálogo de módulos del backend
    const backendResponse = await fetch(
      `${backendApiUrl}/users/module-permissions/catalog`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        cache: "no-store",
        signal: controller.signal,
      },
    );

    // Leer respuesta del backend
    const responseBody =
      await readJsonResponse(backendResponse);

    // Manejar errores HTTP
    if (!backendResponse.ok) {
      return NextResponse.json(
        responseBody ?? {
          message:
            "No fue posible obtener el catálogo de módulos.",
        },
        {
          status: backendResponse.status,
        },
      );
    }

    // Validar respuesta
    if (responseBody === null) {
      return NextResponse.json(
        {
          message:
            "El backend devolvió una respuesta vacía.",
        },
        { status: 502 },
      );
    }

    // Devolver catálogo al frontend
    return NextResponse.json(responseBody, {
      status: backendResponse.status,
    });
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      error.name === "AbortError";

    return NextResponse.json(
      {
        message: isTimeout
          ? "La consulta del catálogo superó el tiempo de espera."
          : "No se pudo conectar con el catálogo de módulos.",
      },
      {
        status: isTimeout ? 504 : 503,
      },
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
