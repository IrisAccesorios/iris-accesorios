import type { VariantAttributes } from "@/types/variant-attributes.types";

import type { PurchaseCatalog, PurchaseVariantValue, RestockSize } from "../types/purchase-variant.types";
import type { CreatePurchaseVariantRequest, CreateRestockPurchaseRequest, RestockPreviewDetail } from "../types/purchases.types";

export const IRIS_ATTRIBUTES = ["material", "colorBase", "colorDetail"] as const;
export const LEGACY_ATTRIBUTES = ["size", "color"] as const;

export function resolvePurchaseCatalog(rows: readonly VariantAttributes[], hint?: string | null): PurchaseCatalog {
  if (rows.some((row) => IRIS_ATTRIBUTES.some((field) => row[field]?.trim()))) return "b";
  if (rows.some((row) => LEGACY_ATTRIBUTES.some((field) => row[field]?.trim()))) return "a";
  return hint === "b" ? "b" : "a";
}

export function variantIdentity(variant: VariantAttributes, catalog: PurchaseCatalog) {
  const fields = catalog === "b" ? IRIS_ATTRIBUTES : LEGACY_ATTRIBUTES;
  return JSON.stringify(fields.map((field) => variant[field]?.trim().toLowerCase() ?? ""));
}

export function toPurchaseVariantRequest(variant: PurchaseVariantValue, catalog: PurchaseCatalog): CreatePurchaseVariantRequest {
  const quantity = Number(variant.quantity);
  const unitCost = Number(variant.unitCost);
  if (catalog === "b") {
    return {
      size: null,
      color: null,
      material: variant.material ?? null,
      colorBase: variant.colorBase ?? null,
      colorDetail: variant.colorDetail?.trim() ? variant.colorDetail : null,
      quantity,
      unitCost,
    };
  }
  return { size: variant.size?.trim() ?? null, color: variant.color?.toUpperCase() ?? null, quantity, unitCost };
}

export function toRestockRow(detail: RestockPreviewDetail): RestockSize {
  return {
    id: detail.inventoryDetailId,
    inventoryDetailId: detail.inventoryDetailId,
    sku: detail.sku,
    size: detail.size,
    color: detail.color,
    material: detail.material,
    colorBase: detail.colorBase,
    colorDetail: detail.colorDetail,
    physicalStock: detail.physicalStock ?? detail.currentStock,
    reservedStock: detail.reservedStock,
    availableStock: detail.availableStock,
    quantity: "",
    unitCost: String(detail.currentUnitCost),
  };
}

export function getRestockVariants(rows: readonly RestockSize[], catalog: PurchaseCatalog): {
  variants: Pick<CreateRestockPurchaseRequest, "existingVariants" | "newVariants">;
  existingIds: string[];
  newIds: string[];
} {
  const variants: Pick<CreateRestockPurchaseRequest, "existingVariants" | "newVariants"> = {
    existingVariants: [],
    newVariants: [],
  };
  const existingIds: string[] = [];
  const newIds: string[] = [];

  for (const row of rows) {
    const quantity = Number(row.quantity);
    if (quantity <= 0) continue;
    if (row.isNew) {
      variants.newVariants.push(toPurchaseVariantRequest(row, catalog));
      newIds.push(row.id);
    } else if (row.inventoryDetailId) {
      variants.existingVariants.push({ inventoryDetailId: row.inventoryDetailId, quantity, unitCost: Number(row.unitCost) });
      existingIds.push(row.id);
    }
  }
  return { variants, existingIds, newIds };
}
