import type { UserOperationDetails } from "../types/user-operation.types";

import { unwrapApiSuccess } from "@/lib/api-response";
import { readJson } from "@/lib/http/read-json";

export interface CreateUserPayload {
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  phone?: string;
  roleIds: string[];
  modulePermissions?: string[];
}

export type { UserRole } from "../types/user-operation.types";

export type CreatedUser = UserOperationDetails & { username: string };

export interface CreateUserResponse {
  status: string;
  message: string;
  data: CreatedUser;
  temporaryPassword: string;
}

interface ApiErrorResponse {
  message?: unknown;
  error?: string | { message?: unknown; details?: unknown };
}

function readMessage(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!Array.isArray(value)) return "";
  return value
    .map((message) => typeof message === "string" ? message.trim() : "")
    .filter(Boolean)
    .join(", ");
}

function getErrorMessage(response: ApiErrorResponse | null): string {
  const error = typeof response?.error === "object" ? response.error : undefined;
  const details = Array.isArray(error?.details) ? error.details : [];
  const message = details
    .map((detail: unknown) => {
      if (typeof detail !== "object" || detail === null) return readMessage(detail);
      const { message, errors } = detail as { message?: unknown; errors?: unknown };
      return readMessage(message) || readMessage(errors);
    })
    .filter(Boolean)
    .join(" ");

  return message || readMessage(error?.message) || readMessage(response?.message)
    || "No fue posible crear el usuario.";
}

export async function createUser(
  payload: CreateUserPayload,
): Promise<CreateUserResponse> {
  const response = await fetch("/api/users", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const responseBody = await readJson(response);

  if (!response.ok) {
    throw new Error(
      getErrorMessage(responseBody as ApiErrorResponse | null),
    );
  }

  const result = unwrapApiSuccess<CreateUserResponse | null>(responseBody);

  if (
    typeof result?.data?.username !== "string" ||
    !result.data.username.trim() ||
    typeof result.temporaryPassword !== "string" ||
    !result.temporaryPassword.trim()
  ) {
    throw new Error(
      "El servidor devolvió una respuesta inválida.",
    );
  }

  return result;
}
