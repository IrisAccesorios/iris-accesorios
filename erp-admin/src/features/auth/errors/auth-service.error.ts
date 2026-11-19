import type { AuthErrorType } from "@/types/auth/auth.types";

export class AuthServiceError extends Error {
  readonly type: AuthErrorType;
  readonly statusCode?: number;

  constructor(type: AuthErrorType, message: string, statusCode?: number) {
    super(message);
    this.name = "AuthServiceError";
    this.type = type;
    this.statusCode = statusCode;
  }
}
