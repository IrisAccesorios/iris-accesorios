export function normalizeBackendImageUrl(url: string): string {
  if (!url) return url;

  if (url.startsWith("http://") || url.startsWith("https://")) {
    return url;
  }

  const backendUrl =
    process.env.NEXT_PUBLIC_BACKEND_URL?.trim().replace(/\/+$/, "") ||
    (process.env.NODE_ENV === "development" ? "http://localhost:3000" : "");

  return `${backendUrl}${url.startsWith("/") ? url : `/${url}`}`;
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json();

    if (
      body &&
      typeof body === "object" &&
      "error" in body &&
      body.error &&
      typeof body.error === "object" &&
      "message" in body.error
    ) {
      return String(body.error.message);
    }

    if (
      body &&
      typeof body === "object" &&
      "message" in body
    ) {
      return String(body.message);
    }
  } catch {
    // Ignorar errores al intentar leer el body.
  }

  return `Error ${response.status}: ${response.statusText}`;
}

export async function ensureOk(response: Response): Promise<void> {
  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }
}
