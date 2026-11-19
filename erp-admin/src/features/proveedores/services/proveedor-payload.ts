import type { SupplierForm } from "@/features/proveedores/schemas/supplierSchema";

export function buildProveedorPayload(data: SupplierForm) {
  const localPhone = data.phone.replace(/\D/g, "").slice(-8);

  return {
    name: data.companyName,
    phone: `+503${localPhone}`,
  };
}
