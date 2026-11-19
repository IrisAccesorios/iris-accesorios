import { useState } from "react";
import type { SupplierForm } from "@/features/proveedores/schemas/supplierSchema";
import { updateProveedor } from "@/features/proveedores/services/updateProveedor";

export function useUpdateProveedor() {
  const [loading, setLoading] = useState(false);

 const update = async (id: string, data: SupplierForm) => {
  
  try {
    setLoading(true);

    const response = await updateProveedor(id, data);

    

    return response;
  } finally {
    setLoading(false);
  }
};
  return {
    update,
    loading,
  };
}