import type { PurchaseVariantErrors } from "../types/purchase-variant.types";

export type PurchaseRowErrors = Record<string, PurchaseVariantErrors>;
type RowGroup = "variants" | "existingVariants" | "newVariants" | "removedItemIds";

function rowField(field: unknown): keyof PurchaseVariantErrors {
  switch (field) {
    case "size":
    case "color":
    case "material":
    case "colorBase":
    case "colorDetail":
    case "quantity":
    case "unitCost":
      return field;
    default:
      return "row";
  }
}

export function addPurchaseRowError(errors: PurchaseRowErrors, id: string, field: unknown, message: string) {
  const row = errors[id] ??= {};
  const key = rowField(field);
  row[key] = row[key] ? `${row[key]} ${message}` : message;
}

export function mapPurchaseRowErrors(
  details: readonly { field: string; message: string }[],
  ids: Partial<Record<RowGroup, readonly string[]>>,
) {
  const rows: PurchaseRowErrors = {};
  const otherMessages: string[] = [];
  for (const { field, message } of details) {
    const path = /^(variants|existingVariants|newVariants|removedItemIds)(?:\[(\d+)\]|\.(\d+))(?:\.(\w+))?$/.exec(field);
    const id = path && ids[path[1] as RowGroup]?.[Number(path[2] ?? path[3])];
    if (path && id && path[1] !== "removedItemIds") addPurchaseRowError(rows, id, path[4], message);
    else otherMessages.push(message);
  }
  return { rows, otherMessages };
}
