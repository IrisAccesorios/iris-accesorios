import { z } from "zod";

type RecoveryEmailValidation =
  | { valid: true; email: string }
  | { valid: false; error: "Ingresa tu correo" | "Ingresa un correo válido" };

const emailFormat = z.string().email();

export const VERIFICATION_CODE_LENGTH = 6;

export function validateVerificationCode(code: string): boolean {
  return /^[0-9]{6}$/.test(code);
}

export type RecoveryPasswordRequirements = {
  minimumLength: boolean;
  maximumLength: boolean;
  mixedCase: boolean;
  number: boolean;
  special: boolean;
};

export function evaluateRecoveryPasswordRequirements(password: string): RecoveryPasswordRequirements {
  return {
    minimumLength: password.length >= 8,
    maximumLength: password.length <= 100,
    mixedCase: /[A-Z]/.test(password) && /[a-z]/.test(password),
    number: /[0-9]/.test(password),
    special: /[\p{P}\p{S}]/u.test(password),
  };
}

export function validateRecoveryPasswords(newPassword: string, confirmPassword: string): boolean {
  const requirements = evaluateRecoveryPasswordRequirements(newPassword);
  return newPassword.length > 0 && confirmPassword.length > 0
    && Object.values(requirements).every(Boolean)
    && !/[\r\n\u2028\u2029]/.test(newPassword)
    && newPassword === confirmPassword;
}

export function validateRecoveryEmail(value: string): RecoveryEmailValidation {
  const email = value.trim();

  if (!email) {
    return { valid: false, error: "Ingresa tu correo" };
  }

  const result = emailFormat.safeParse(email);

  if (!result.success) {
    return { valid: false, error: "Ingresa un correo válido" };
  }

  return { valid: true, email: result.data };
}
