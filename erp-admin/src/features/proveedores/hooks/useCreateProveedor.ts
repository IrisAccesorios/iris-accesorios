import { useMemo, useState } from "react";
import type { SupplierForm } from "@/features/proveedores/schemas/supplierSchema";
import { createProveedor } from "@/features/proveedores/services/createProveedor";
import { singleFlight } from "@/features/proveedores/services/single-flight";

export function useCreateProveedor() {
  const [loading, setLoading] = useState(false);
  const request = useMemo(() => singleFlight(async (data: SupplierForm) => {
      setLoading(true);
      try { return await createProveedor(data); }
      finally { setLoading(false); }
    }), []);

  const create = (data: SupplierForm) => request(data);

  return {
    create,
    loading,
  };
}
