import type { SupplierForm } from "@/features/proveedores/schemas/supplierSchema";

export type SupplierPayload = {
  name?: string;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  nrc?: string | null;
  taxpayerType?: string | null;
  nit?: string | null;
  economicActivity?: string | null;
};

type PayloadOptions =
  | { mode: "create" }
  | { mode: "update"; original: SupplierForm };

const optionalFields = [
  "contactName", "phone", "email", "address", "nrc", "taxpayerType", "nit", "economicActivity",
] as const;

function normalizeField(field: (typeof optionalFields)[number], value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (field === "email") return trimmed.toLowerCase();
  if (field === "taxpayerType") return trimmed.toUpperCase();
  if (field === "phone") return `+503${trimmed.replace(/\D/g, "").slice(-8)}`;
  return trimmed;
}

export function buildProveedorPayload(
  data: SupplierForm,
  options: PayloadOptions,
): SupplierPayload {
  const payload: SupplierPayload = {};
  if (options.mode === "create" || data.companyName !== options.original.companyName) {
    payload.name = data.companyName.trim();
  }

  for (const field of optionalFields) {
    const current = data[field];
    const original = options.mode === "update" ? options.original[field] : undefined;
    if (options.mode === "update" && current === original) continue;
    payload[field] = normalizeField(field, current);
  }

  return payload;
}
