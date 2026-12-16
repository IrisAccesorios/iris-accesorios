import type { SupplierForm } from "@/features/proveedores/schemas/supplierSchema";
import type { ProveedorMutationResponse } from "@/features/proveedores/types/proveedor.types";

import { requestProveedores } from "@/features/proveedores/services/proveedor-api";
import { buildProveedorPayload } from "./proveedor-payload";

export async function updateProveedor(
  id: string,
  data: SupplierForm,
  original: SupplierForm,
): Promise<ProveedorMutationResponse> {
  const { response, body } = await requestProveedores(
    `/api/proveedores/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildProveedorPayload(data, { mode: "update", original })),
    },
  );

  return {
    status: response.status,
    data: body,
  };
}
