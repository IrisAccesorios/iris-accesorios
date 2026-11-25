import type { VariantAttributes } from "@/types/variant-attributes.types";

export type PurchaseCatalog = "a" | "b";
export type PurchaseVariantField = keyof VariantAttributes | "quantity" | "unitCost";

export interface PurchaseVariantValue extends VariantAttributes {
  id: string;
  catalogContext?: PurchaseCatalog;
  quantity: string;
  unitCost: string;
}

export interface RestockSize extends PurchaseVariantValue {
  inventoryDetailId?: string;
  sku?: string;
  physicalStock?: number;
  reservedStock?: number;
  availableStock?: number;
  isNew?: boolean;
}

export type PurchaseVariantErrors = Partial<Record<PurchaseVariantField | "row", string>>;
