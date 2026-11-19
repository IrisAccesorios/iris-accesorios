import { useState } from "react";
import type { SupplierForm } from "@/features/proveedores/schemas/supplierSchema";
import { createProveedor } from "@/features/proveedores/services/createProveedor";

export function useCreateProveedor() {
  const [loading, setLoading] = useState(false);

  const create = async (data: SupplierForm) => {
    try {
      setLoading(true);

      const response = await createProveedor(data);

      return response;
    } finally {
      setLoading(false);
    }
  };

  return {
    create,
    loading,
  };
}