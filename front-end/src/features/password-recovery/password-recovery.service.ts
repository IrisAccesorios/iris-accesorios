import { ApiRequestError, apiRequest } from "@/lib/api-client";

import type { RecoveryAuthorization, RecoveryMessage, RecoverySuccess, RequestCodeBody, ResetPasswordBody, VerifyCodeBody } from "./password-recovery.types";

const REQUEST_CODE_PATH = "/ecommerce/auth/forgot-password";

export function requestCode(email: string, signal?: AbortSignal) {
  return apiRequest<RecoverySuccess<RecoveryMessage>, RequestCodeBody>(REQUEST_CODE_PATH, {
    method: "POST",
    body: { email: email.trim() },
    signal,
  });
}

export function resendCode(email: string, signal?: AbortSignal) {
  return requestCode(email, signal);
}

export async function verifyCode(email: string, code: string, signal?: AbortSignal): Promise<RecoverySuccess<RecoveryAuthorization>> {
  if (typeof code !== "string" || !/^[0-9]{6}$/.test(code)) {
    throw new Error("El código debe contener exactamente seis dígitos.");
  }
  const response = await apiRequest<unknown, VerifyCodeBody>("/ecommerce/auth/verify-reset-code", {
    method: "POST",
    body: { email: email.trim(), code },
    signal,
  });
  if (typeof response !== "object" || response === null || !("success" in response) || response.success !== true || !("data" in response)) {
    throw new Error("La respuesta de verificación no es válida.");
  }
  const data = response.data;
  if (typeof data !== "object" || data === null ||
      !("resetAuthorization" in data) || typeof data.resetAuthorization !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(data.resetAuthorization) ||
      !("expiresIn" in data) || typeof data.expiresIn !== "number" || !Number.isSafeInteger(data.expiresIn) || data.expiresIn <= 0) {
    throw new Error("La respuesta de verificación no es válida.");
  }
  return { success: true, data: { resetAuthorization: data.resetAuthorization, expiresIn: data.expiresIn } };
}

export function getVerificationErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 401 && error.code === "INVALID_RESET_CODE") return "El código no es válido o ha expirado";
    if (error.status === 400) return "Revisa el correo y el código e inténtalo de nuevo.";
  }
  return getRecoveryErrorMessage(error);
}

export async function resetPassword(resetAuthorization: string, newPassword: string, confirmPassword: string, signal?: AbortSignal): Promise<RecoverySuccess<RecoveryMessage>> {
  if (typeof resetAuthorization !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(resetAuthorization)) {
    throw new Error("Solicita un nuevo código para recuperar tu contraseña.");
  }
  const response = await apiRequest<unknown, ResetPasswordBody>("/ecommerce/auth/reset-password", {
    method: "POST",
    body: { resetAuthorization, newPassword, confirmPassword },
    signal,
  });
  if (typeof response !== "object" || response === null || !("success" in response) || response.success !== true || !("data" in response) ||
      typeof response.data !== "object" || response.data === null || !("message" in response.data) ||
      typeof response.data.message !== "string" || response.data.message.trim().length === 0) {
    throw new Error("La respuesta de actualización de contraseña no es válida.");
  }
  return { success: true, data: { message: response.data.message } };
}

export function getResetPasswordFailure(error: unknown): { kind: "confirmation" | "authorization" | "request"; message: string } {
  if (error instanceof ApiRequestError) {
    if (error.status === 400 && error.code === "PASSWORD_CONFIRMATION_MISMATCH") {
      return { kind: "confirmation", message: "Las contraseñas no coinciden." };
    }
    if (error.status === 401 && error.code === "INVALID_RESET_AUTHORIZATION") {
      return { kind: "authorization", message: "La autorización no es válida o ha expirado. Solicita un nuevo código." };
    }
    if (error.status === 400) return { kind: "request", message: "Revisa los datos y los requisitos de la nueva contraseña." };
  }
  return { kind: "request", message: getRecoveryErrorMessage(error) };
}

export function getRecoveryErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 429 || error.code === "RESET_RATE_LIMITED") {
      return "Demasiadas solicitudes, inténtalo más tarde";
    }
    if (error.status === 503 || error.code === "RESET_NOT_CONFIGURED") {
      return "recuperación temporalmente indisponible";
    }
    if (error.status === 400) return "Revisa el correo e inténtalo de nuevo.";
    if (error.status === 0) return "No se pudo conectar con el servidor. Inténtalo de nuevo.";
  }
  return "No se pudo completar la solicitud. Inténtalo de nuevo.";
}
