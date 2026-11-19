import type { ApiErrorPayload } from "../types/proveedor.types";

export class ProveedorServiceError extends Error {
  readonly status: number;
  readonly payload: ApiErrorPayload | null;

  constructor(
    message: string,
    status: number,
    payload: ApiErrorPayload | null = null,
  ) {
    super(message);
    this.name = "ProveedorServiceError";
    this.status = status;
    this.payload = payload;
  }
}
