import { getVariantLabel } from "@/lib/product-variants";
import type { ProductVariant } from "@/types/products/product.types";

export default function VariantCombinationOptions({
  variants,
  selectedId,
  onSelect,
  disabled,
}: {
  variants: ProductVariant[];
  selectedId?: string;
  onSelect: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className="mb-3 text-sm font-semibold">Variante</legend>
      <div className="flex flex-wrap gap-2">
        {variants.map((variant) => (
          <button
            type="button"
            key={variant.id}
            aria-pressed={selectedId === variant.id}
            disabled={!variant.available}
            onClick={() => onSelect(variant.id)}
            className={`min-h-12 max-w-full rounded-lg border-2 bg-white px-3 py-2 text-sm font-medium wrap-anywhere transition disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400 ${selectedId === variant.id ? "border-slate-950 text-slate-950 shadow-sm" : "border-slate-400 text-slate-700"}`}
          >
            {getVariantLabel(variant)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
