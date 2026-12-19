import type { Proveedor } from "@/features/proveedores/types/proveedor.types";
import type { SupplierForm } from "@/features/proveedores/schemas/supplierSchema";

export const emptySupplierForm: SupplierForm = {
  companyName: "", contactName: "", phone: "", email: "", address: "",
  nrc: "", taxpayerType: "", nit: "", economicActivity: "",
};

export function providerToSupplierForm(provider: Proveedor): SupplierForm {
  return {
    companyName: provider.provider ?? "", contactName: provider.contactName ?? "",
    phone: provider.phone ?? "", email: provider.email ?? "", address: provider.address ?? "",
    nrc: provider.nrc ?? "", taxpayerType: provider.taxpayerType ?? "", nit: provider.nit ?? "",
    economicActivity: provider.economicActivity ?? "",
  };
}

export function supplierFieldForMessage(message: string): keyof SupplierForm {
  const value = message.toLowerCase();
  if (value.includes("phone") || value.includes("teléfono") || value.includes("telefono")) return "phone";
  if (value.includes("email") || value.includes("correo")) return "email";
  if (value.includes("nrc")) return "nrc";
  if (value.includes("nit")) return "nit";
  if (value.includes("taxpayer") || value.includes("contribuyente")) return "taxpayerType";
  if (value.includes("address") || value.includes("dirección") || value.includes("direccion")) return "address";
  if (value.includes("contact")) return "contactName";
  return "companyName";
}
