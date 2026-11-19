export type PurchaseVariantField = "size" | "quantity" | "unitCost" | "color";

export interface PurchaseVariantValue {
  id: string;
  size: string;
  quantity: string;
  unitCost: string;
  color: string;
}

export interface PurchaseVariantErrors {
  size?: string;
  quantity?: string;
  unitCost?: string;
  color?: string;
}
