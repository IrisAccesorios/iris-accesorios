import type { PurchaseCatalog, PurchaseVariantValue } from "../types/purchase-variant.types";
import type { ProductGender, UpdatePurchaseRequest, UpdatePurchaseVariantRequest } from "../types/purchases.types";
import { IRIS_ATTRIBUTES, LEGACY_ATTRIBUTES, toPurchaseVariantRequest } from "./purchase-variants";

export type PurchaseEditSnapshot = {
  date: string;
  supplierId: string;
  productName: string;
  brand: string;
  categoryId: string;
  gender: ProductGender | null;
  catalogContext: PurchaseCatalog;
  variants: PurchaseVariantValue[];
};

export function getPurchaseChanges(
  original: PurchaseEditSnapshot,
  current: PurchaseEditSnapshot,
  replacementInvoice: File | null,
  removeInvoice: boolean,
) {
  const patch: UpdatePurchaseRequest = {};
  if (original.date !== current.date) patch.purchaseDate = current.date;
  if (original.supplierId !== current.supplierId) patch.supplierId = current.supplierId;
  if (original.productName.trim() !== current.productName.trim()) patch.productName = current.productName.trim();
  if (original.brand.trim() !== current.brand.trim()) patch.brand = current.brand.trim();
  if (original.categoryId !== current.categoryId) patch.categoryId = Number(current.categoryId);
  if (original.gender !== current.gender) patch.gender = current.gender;
  if (removeInvoice && !replacementInvoice) patch.invoiceUrl = null;

  const remainingIds = new Set(current.variants.map(({ id }) => id));
  const removed = original.variants.filter(({ id }) => !remainingIds.has(id)).map(({ id }) => id);
  if (removed.length) patch.removedItemIds = removed;

  const originalById = new Map(original.variants.map((variant) => [variant.id, variant]));
  const variants: UpdatePurchaseVariantRequest[] = [];
  const variantIds: string[] = [];
  for (const variant of current.variants) {
    const previous = originalById.get(variant.id);
    const catalog = variant.catalogContext ?? current.catalogContext;
    const next = toPurchaseVariantRequest(variant, catalog);
    if (!previous) {
      variants.push(next);
      variantIds.push(variant.id);
      continue;
    }
    const before = toPurchaseVariantRequest(previous, catalog);
    const changes: UpdatePurchaseVariantRequest = {};
    const fields = catalog === "b" ? IRIS_ATTRIBUTES : LEGACY_ATTRIBUTES;
    for (const field of fields) {
      if (before[field] !== next[field]) changes[field] = next[field];
    }
    if (before.quantity !== next.quantity) changes.quantity = next.quantity;
    if (before.unitCost !== next.unitCost) changes.unitCost = next.unitCost;
    if (Object.keys(changes).length) {
      variants.push({ id: variant.id, ...changes });
      variantIds.push(variant.id);
    }
  }
  if (variants.length) patch.variants = variants;
  return { patch, variantIds, hasChanges: Boolean(replacementInvoice || Object.keys(patch).length) };
}
