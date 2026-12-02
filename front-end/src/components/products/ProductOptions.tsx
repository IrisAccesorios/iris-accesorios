"use client";

import VariantCombinationOptions from "@/components/products/VariantCombinationOptions";
import { useCart } from "@/hooks/cart/useCart";
import { getVariantLabel, usesVariantCombinations } from "@/lib/product-variants";
import type { Product, ProductVariant } from "@/types/products/product.types";
import { Minus, Plus, ShoppingCart } from "lucide-react";
import { useState } from "react";

export default function ProductOptions({ product, variants }: { product: Product; variants: ProductVariant[] }) {
  const { addToCart } = useCart();
  const showCombinations = usesVariantCombinations(variants);
  const availableCombinations = showCombinations
    ? variants.filter((variant) => variant.available && variant.stock > 0)
    : [];
  const onlyCombination = availableCombinations.length === 1 ? availableCombinations[0] : undefined;
  const colors = Array.from(new Map(variants.map((variant) => [variant.color.name, variant.color])).values());
  const [color, setColor] = useState(colors[0]?.name ?? "");
  const [selectedId, setSelectedId] = useState(() =>
    variants.find((variant) => variant.available && (showCombinations || variant.color.name === color))?.id,
  );
  const [quantity, setQuantity] = useState(1);
  const [isAdding, setIsAdding] = useState(false);
  const [cartError, setCartError] = useState("");

  const sizes = variants.filter((variant) => variant.color.name === color);
  const selected = onlyCombination ?? variants.find((variant) => variant.id === selectedId);
  const available = Boolean(selected?.available && selected.stock > 0);

  function selectVariant(id?: string) {
    setSelectedId(id);
    setQuantity(1);
  }

  function chooseColor(value: string) {
    setColor(value);
    selectVariant(variants.find((variant) => variant.color.name === value && variant.available)?.id);
  }

  async function handleAddToCart() {
    if (!selected || !available || isAdding) return;
    setCartError("");
    setIsAdding(true);
    try {
      await addToCart(product, selected, quantity);
    } catch (error) {
      setCartError(error instanceof Error ? error.message : "No se pudo agregar el producto al carrito.");
    } finally {
      setIsAdding(false);
    }
  }

  return (
    <div className="mt-6 space-y-5">
      {onlyCombination ? (
        <p className="text-sm leading-6 text-brand-text-oscuro">{getVariantLabel(onlyCombination)}</p>
      ) : showCombinations ? (
        <VariantCombinationOptions variants={variants} selectedId={selectedId} onSelect={selectVariant} disabled={isAdding} />
      ) : (
        <>
          {colors.length > 0 && (
            <div>
              <p className="mb-3 text-sm font-semibold">Color</p>
              <div className="flex flex-wrap gap-3">
                {colors.map((item, index) => (
                  <button
                    type="button"
                    key={item.name}
                    onClick={() => chooseColor(item.name)}
                    aria-label={`Seleccionar color ${index + 1}`}
                    aria-pressed={color === item.name}
                    className={`h-8 w-8 rounded-full border-2 ${color === item.name ? "border-brand-primary ring-2 ring-brand-primary-soft" : "border-slate-300"}`}
                    style={{ backgroundColor: item.hex }}
                  />
                ))}
              </div>
            </div>
          )}
          {sizes.length > 0 && (
            <div>
              <p className="mb-3 text-sm font-semibold">Talla</p>
              <div className="flex flex-wrap gap-2">
                {sizes.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    disabled={!item.available}
                    onClick={() => selectVariant(item.id)}
                    aria-pressed={selectedId === item.id}
                    className={`h-12 min-w-12 rounded-lg border-2 bg-white px-3 text-sm font-medium transition ${selectedId === item.id ? "border-slate-950 text-slate-950 shadow-sm" : "border-slate-400 text-slate-700 hover:border-slate-700"} disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400`}
                  >
                    {item.size}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <div>
        <p className="mb-3 text-sm font-semibold">Cantidad</p>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex h-11 items-center overflow-hidden rounded-md border border-[#d9dde5] bg-brand-primary-subtle">
            <button type="button" aria-label="Disminuir cantidad" disabled={quantity <= 1 || isAdding} onClick={() => setQuantity((value) => Math.max(1, value - 1))} className="flex h-full w-10 items-center justify-center disabled:opacity-30"><Minus className="h-4 w-4" /></button>
            <span className="min-w-8 text-center text-sm font-medium">{quantity}</span>
            <button type="button" aria-label="Aumentar cantidad" disabled={!selected || quantity >= selected.stock || isAdding} onClick={() => setQuantity((value) => Math.min(selected?.stock ?? 1, value + 1))} className="flex h-full w-10 items-center justify-center disabled:opacity-30"><Plus className="h-4 w-4" /></button>
          </div>
          <button type="button" onClick={() => void handleAddToCart()} disabled={!available || isAdding} className="flex h-11 min-w-44 items-center justify-center gap-2 rounded bg-brand-primary px-4 text-sm font-semibold text-brand-text-claro transition hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-50"><ShoppingCart className="h-4 w-4" />{isAdding ? "Agregando..." : "Añadir al carrito"}</button>
        </div>
        {selected && <p className="mt-2 text-xs text-slate-500">Máximo {selected.stock} unidades</p>}
        {cartError && <p role="alert" className="mt-2 text-sm text-red-600">{cartError}</p>}
      </div>
    </div>
  );
}
