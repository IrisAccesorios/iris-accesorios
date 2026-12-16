import type { PurchaseCatalog, PurchaseVariantValue } from "./purchase-variant.types";
import type { ProductGender } from "./purchases.types";

export type ExistingInvoice = {
  name: string;
  mimeType: "image/png" | "image/jpeg" | "application/pdf";
  url: string;
};

export type EditablePurchase = {
  id: string;
  reference: string;
  date: string;
  supplierId: string;
  supplierName?: string;
  product: {
    id: string;
    name: string;
    sku: string;
    category: string;
    brand?: string;
    gender?: ProductGender | null;
    catalogContext: PurchaseCatalog;
    variants: PurchaseVariantValue[];
  };
  existingInvoice: ExistingInvoice | null;
};
