import { useMemo, useState } from "react";
import type { SupplierForm } from "@/features/proveedores/schemas/supplierSchema";
import { updateProveedor } from "@/features/proveedores/services/updateProveedor";
import { singleFlight } from "@/features/proveedores/services/single-flight";

export function useUpdateProveedor() {
  const [loading, setLoading] = useState(false);
  const request = useMemo(() => singleFlight(async (id: string, data: SupplierForm, original: SupplierForm) => {
      setLoading(true);
      try { return await updateProveedor(id, data, original); }
      finally { setLoading(false); }
    }), []);

 const update = (id: string, data: SupplierForm, original: SupplierForm) => request(id, data, original);
  return {
    update,
    loading,
  };
}
