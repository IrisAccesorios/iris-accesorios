import type { ProductVariant, PublicProductVariant } from "@/types/products/product.types";

export function normalizeProductVariants(variants: PublicProductVariant[] = []): ProductVariant[] {
  return variants.flatMap((variant) => {
    if (!variant.id) return [];

    const color = variant.color;
    const hex = typeof color === "string" ? color.trim() : color?.hex?.trim() ?? "";
    const stock = Number(variant.stock ?? 0);

    return [{
      id: variant.id,
      sku: variant.sku ?? variant.id,
      size: variant.size?.trim() ?? "",
      color: { name: typeof color === "string" ? hex : color?.name?.trim() || hex, hex },
      material: variant.material?.trim(),
      colorBase: variant.colorBase?.trim(),
      colorDetail: variant.colorDetail?.trim(),
      stock,
      available: stock > 0 && variant.available !== false && variant.stockStatus !== "OUT_OF_STOCK",
    }];
  });
}

export function usesVariantCombinations(variants: ProductVariant[]) {
  return variants.some((variant) =>
    variant.material || variant.colorBase || variant.colorDetail || !variant.size || !variant.color.hex,
  );
}

export function getVariantLabel(variant: ProductVariant) {
  return [variant.material, variant.colorBase, variant.colorDetail].filter(Boolean).join(" / ") ||
    [variant.size, variant.color.name].filter(Boolean).join(" / ") || variant.sku;
}
