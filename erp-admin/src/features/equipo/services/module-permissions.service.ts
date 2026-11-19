
import { unwrapApiSuccess } from "@/lib/api-response";

import type {
  ModulePermissionOption,
} from "../types/module-permissions.types";

interface CatalogResponse {
  status: string;
  message: string;
  data: ModulePermissionOption[];
}

interface ApiErrorResponse {
  message?: string | string[];
  error?: string;
  statusCode?: number;
}

function getErrorMessage(
  response: ApiErrorResponse | null,
): string {
  if (Array.isArray(response?.message)) {
    return response.message.join(", ");
  }

  if (typeof response?.message === "string") {
    return response.message;
  }

  return "No fue posible cargar los módulos.";
}

export async function listModulePermissions(
  signal?: AbortSignal,
): Promise<ModulePermissionOption[]> {
  const response = await fetch(
    "/api/users/module-permissions/catalog",
    {
      method: "GET",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
      },
      cache: "no-store",
      signal,
    },
  );

  const responseBody: unknown = await response
    .json()
    .catch(() => null);

  if (!response.ok) {
    throw new Error(
      getErrorMessage(
        responseBody as ApiErrorResponse | null,
      ),
    );
  }

  const normalizedBody =
    unwrapApiSuccess<unknown>(responseBody);

  if (
    typeof normalizedBody !== "object" ||
    normalizedBody === null ||
    !("data" in normalizedBody) ||
    !Array.isArray(normalizedBody.data)
  ) {
    throw new Error(
      "El servidor devolvió un catálogo de módulos inválido.",
    );
  }

  return (normalizedBody as CatalogResponse).data;
}



import type {
  UserModulePermissions,
  UpdateModulePermissionsPayload,
} from "../types/module-permissions.types";

interface UserPermissionsApiResponse {
  success: boolean;
  data: {
    status: string;
    message: string;
    data: UserModulePermissions;
  };
}

function getApiMessage(body: unknown): string | null {
  if (!body || typeof body !== "object") {
    return null;
  }

  const value = body as {
    message?: string | string[];
    data?: {
      message?: string | string[];
    };
  };

  const message = value.data?.message ?? value.message;

  if (Array.isArray(message)) {
    return message.join(", ");
  }

  return typeof message === "string" ? message : null;
}

export async function getUserModulePermissions(
  userId: string,
  signal?: AbortSignal,
): Promise<UserModulePermissions> {
  const response = await fetch(
    `/api/users/${encodeURIComponent(userId)}/module-permissions`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal,
    },
  );

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      getApiMessage(body) ??
        "No fue posible consultar los permisos del usuario.",
    );
  }

  const result = body as UserPermissionsApiResponse;

  if (
    !result?.data?.data ||
    !Array.isArray(result.data.data.assignedModules) ||
    !Array.isArray(result.data.data.modules)
  ) {
    throw new Error(
      "La respuesta de permisos del usuario no tiene el formato esperado.",
    );
  }

  return result.data.data;
}

export async function updateUserModulePermissions(
  userId: string,
  payload: UpdateModulePermissionsPayload,
): Promise<void> {
  const response = await fetch(
    `/api/users/${encodeURIComponent(userId)}/module-permissions`,
    {
      method: "PUT",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      getApiMessage(body) ??
        "No fue posible actualizar los permisos del usuario.",
    );
  }

  if (
    !body ||
    typeof body !== "object" ||
    !("success" in body) ||
    body.success !== true
  ) {
    throw new Error(
      "No se pudo confirmar la actualización de permisos.",
    );
  }
}
