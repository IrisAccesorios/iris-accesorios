import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { readAccessToken } from "@/lib/auth-session";

const DELETE_ACCOUNT_PATH = "/customers/me";

export async function deleteCustomerAccount(currentPassword: string): Promise<void> {
  const accessToken = readAccessToken();

  if (!accessToken) {
    throw new ApiRequestError(
      "Se requiere una sesión activa para eliminar la cuenta.",
      401,
      null,
      "UNAUTHORIZED",
    );
  }

  await apiRequest(
    DELETE_ACCOUNT_PATH,
    {
      method: "DELETE",
      body: { currentPassword },
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );
}
