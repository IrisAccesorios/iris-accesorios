import { API_BASE_URL } from "@/config/api";

type PublicApiRequestOptions = {
  cacheTtlMs?: number;
  cache?: RequestCache;
};

type CacheEntry = {
  value: unknown;
  expiresAt: number;
};

const responseCache = new Map<string, CacheEntry>();
const pendingRequests = new Map<string, Promise<unknown | null>>();

export class PublicApiRequestError extends Error {
  status: number;
  response: unknown;

  constructor(
    message: string,
    status: number,
    response: unknown,
  ) {
    super(message);
    this.name = "PublicApiRequestError";
    this.status = status;
    this.response = response;
  }
}

function getErrorMessage(
  responseData: unknown,
  fallbackMessage: string,
): string {
  if (
    typeof responseData !== "object" ||
    responseData === null
  ) {
    return fallbackMessage;
  }

  const message = (
    responseData as {
      message?: unknown;
    }
  ).message;

  if (Array.isArray(message)) {
    return message.join(" ");
  }

  if (typeof message === "string") {
    return message;
  }

  const nestedError = (
    responseData as {
      error?: unknown;
    }
  ).error;

  if (
    typeof nestedError === "object" &&
    nestedError !== null
  ) {
    const nestedMessage = (
      nestedError as {
        message?: unknown;
      }
    ).message;

    if (typeof nestedMessage === "string") {
      return nestedMessage;
    }
  }

  return fallbackMessage;
}

async function readJsonResponse(
  response: Response,
): Promise<unknown> {
  if (response.status === 204) {
    return null;
  }

  if (
    !response.headers
      .get("content-type")
      ?.includes("application/json")
  ) {
    return null;
  }

  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function executePublicRequest<T>(
  path: string,
  signal?: AbortSignal,
  cache?: RequestCache,
): Promise<T | null> {
  try {
    const response = await fetch(
      `${API_BASE_URL}${path}`,
      {
        method: "GET",
        credentials: "omit",
        headers: {
          Accept: "application/json",
        },
        signal,
        cache,
      },
    );

    const responseData =
      await readJsonResponse(response);

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new PublicApiRequestError(
        getErrorMessage(
          responseData,
          "No se pudo obtener el contenido público.",
        ),
        response.status,
        responseData,
      );
    }

    return responseData as T;
  } catch (error) {
    if (
      error instanceof PublicApiRequestError
    ) {
      throw error;
    }

    if (
      error instanceof DOMException &&
      error.name === "AbortError"
    ) {
      throw error;
    }

    throw new PublicApiRequestError(
      "No se pudo conectar con el servidor.",
      0,
      null,
    );
  }
}

function waitWithAbort<T>(
  request: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!signal) {
    return request;
  }

  if (signal.aborted) {
    return Promise.reject(
      new DOMException(
        "La solicitud fue cancelada.",
        "AbortError",
      ),
    );
  }

  return new Promise<T>(
    (resolve, reject) => {
      const handleAbort = () => {
        signal.removeEventListener(
          "abort",
          handleAbort,
        );

        reject(
          new DOMException(
            "La solicitud fue cancelada.",
            "AbortError",
          ),
        );
      };

      signal.addEventListener(
        "abort",
        handleAbort,
        {
          once: true,
        },
      );

      request.then(
        (value) => {
          signal.removeEventListener(
            "abort",
            handleAbort,
          );

          resolve(value);
        },
        (error) => {
          signal.removeEventListener(
            "abort",
            handleAbort,
          );

          reject(error);
        },
      );
    },
  );
}

export async function publicApiRequest<T>(
  path: string,
  signal?: AbortSignal,
  options: PublicApiRequestOptions = {},
): Promise<T | null> {
  const cacheTtlMs = Math.max(
    0,
    options.cacheTtlMs ?? 0,
  );

  if (cacheTtlMs === 0) {
    return executePublicRequest<T>(
      path,
      signal,
      options.cache,
    );
  }

  const cached = responseCache.get(path);

  if (cached) {
    if (cached.expiresAt > Date.now()) {
      return cached.value as T | null;
    }

    responseCache.delete(path);
  }

  let pending =
    pendingRequests.get(path) as
      | Promise<T | null>
      | undefined;

  if (!pending) {
    pending = executePublicRequest<T>(
      path,
      undefined,
      options.cache,
    )
      .then((value) => {
        responseCache.set(path, {
          value,
          expiresAt:
            Date.now() + cacheTtlMs,
        });

        return value;
      })
      .finally(() => {
        pendingRequests.delete(path);
      });

    pendingRequests.set(
      path,
      pending as Promise<unknown | null>,
    );
  }

  return waitWithAbort(
    pending,
    signal,
  );
}
