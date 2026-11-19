import type { UnlockedUserDetails as UnlockedUser } from "../types/user-operation.types";

import { unwrapApiSuccess } from "@/lib/api-response";

export type { UnlockedUserRole } from "../types/user-operation.types";

export type { UnlockedUserDetails as UnlockedUser } from "../types/user-operation.types";

export interface UnlockUserResponse {
  status: string;
  message: string;
  data: UnlockedUser;
}

interface ApiErrorResponse {
  message?: string | string[];
  error?: string;
  statusCode?: number;
}

function getErrorMessage(
  responseBody: ApiErrorResponse | null,
): string {
  if (Array.isArray(responseBody?.message)) {
    return responseBody.message.join(", ");
  }

  if (typeof responseBody?.message === "string") {
    return responseBody.message;
  }

  return "No fue posible desbloquear el usuario.";
}

export async function unlockUser(
  userId: string,
): Promise<UnlockUserResponse> {
  if (!userId.trim()) {
    throw new Error(
      "El identificador del usuario es obligatorio.",
    );
  }

  const response = await fetch(
    `/api/users/${encodeURIComponent(userId)}/unlock`,
    {
      method: "PATCH",
      headers: {
        Accept: "application/json",
      },
    },
  );

  const responseBody:
    | UnlockUserResponse
    | ApiErrorResponse
    | null = await response
    .json()
    .catch(() => null);

  if (!response.ok) {
    throw new Error(
      getErrorMessage(
        responseBody as ApiErrorResponse | null,
      ),
    );
  }

  const normalizedBody = unwrapApiSuccess<UnlockUserResponse | null>(
    responseBody,
  );

  if (
    !normalizedBody ||
    !("data" in normalizedBody)
  ) {
    throw new Error(
      "El servidor devolvió una respuesta inválida.",
    );
  }

  return normalizedBody;
}
