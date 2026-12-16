import type { SupplierForm } from "@/features/proveedores/schemas/supplierSchema";
import type { ProveedorMutationResponse } from "@/features/proveedores/types/proveedor.types";

import { requestProveedores } from "@/features/proveedores/services/proveedor-api";
import { buildProveedorPayload } from "./proveedor-payload";

export async function createProveedor(
  data: SupplierForm,
): Promise<ProveedorMutationResponse> {
  const { response, body } = await requestProveedores(
    "/api/proveedores",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildProveedorPayload(data, { mode: "create" })),
    },
  );

  return {
    status: response.status,
    data: body,
  };
}
