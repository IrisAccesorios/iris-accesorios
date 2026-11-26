"use client";

import { Minus, Plus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import VariantCombinationOptions from "@/components/products/VariantCombinationOptions";
import { usesVariantCombinations } from "@/lib/product-variants";
import type { ProductVariant } from "@/types/products/product.types";

interface BuyNowVariantModalProps {
  productName: string;
  variants: ProductVariant[];
  onClose: () => void;
  onConfirm: (
    variant: ProductVariant,
    quantity: number,
  ) => void | Promise<void>;
  title?: string;
  confirmLabel?: string;
  pendingLabel?: string;
  isConfirming?: boolean;
}

export default function BuyNowVariantModal({
  productName,
  variants,
  onClose,
  onConfirm,
  title = "Elige tu producto",
  confirmLabel = "Ir a comprar",
  pendingLabel = "Procesando...",
  isConfirming = false,
}: BuyNowVariantModalProps) {
  const availableVariants = useMemo(
    () =>
      variants.filter(
        (variant) =>
          variant.available &&
          variant.stock > 0,
      ),
    [variants],
  );
  const showCombinations = usesVariantCombinations(availableVariants);

  const colors = useMemo(
    () =>
      Array.from(
        new Map(
          availableVariants.map((variant) => [
            variant.color.hex,
            variant.color,
          ]),
        ).values(),
      ),
    [availableVariants],
  );

  const [colorHex, setColorHex] = useState(
    colors[0]?.hex ?? "",
  );

  const sizes = availableVariants.filter(
    (variant) =>
      variant.color.hex === colorHex,
  );

  const [variantId, setVariantId] = useState(
    (showCombinations ? availableVariants : sizes)[0]?.id ?? "",
  );

  const selectedVariant =
    availableVariants.find(
      (variant) =>
        variant.id === variantId,
    );

  const [quantity, setQuantity] =
    useState(1);

  useEffect(() => {
    const previousOverflow =
      document.body.style.overflow;

    document.body.style.overflow =
      "hidden";

    return () => {
      document.body.style.overflow =
        previousOverflow;
    };
  }, []);

  const chooseColor = (
    nextColorHex: string,
  ) => {
    const firstForColor =
      availableVariants.find(
        (variant) =>
          variant.color.hex ===
          nextColorHex,
      );

    setColorHex(nextColorHex);
    setVariantId(
      firstForColor?.id ?? "",
    );
    setQuantity(1);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="presentation"
      onClick={(event) => {
        event.stopPropagation();

        if (
          event.target === event.currentTarget &&
          !isConfirming
        ) {
          onClose();
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="variant-modal-title"
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
        onClick={(event) =>
          event.stopPropagation()
        }
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="variant-modal-title"
              className="text-xl font-bold text-slate-950"
            >
              {title}
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              {productName}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isConfirming}
            aria-label="Cerrar selección"
            className="rounded-full p-2 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {showCombinations && (
          <div className="mt-6">
            <VariantCombinationOptions
              variants={availableVariants}
              selectedId={variantId}
              onSelect={(id) => {
                setVariantId(id);
                setQuantity(1);
              }}
              disabled={isConfirming}
            />
          </div>
        )}

        {!showCombinations && colors.length > 0 ? (
          <div className="mt-6">
            <p className="mb-3 text-sm font-semibold">
              Color
              <span className="ml-2 font-normal text-slate-500">
                {selectedVariant?.color.name}
              </span>
            </p>

            <div className="flex flex-wrap gap-3">
              {colors.map((color) => (
                <button
                  type="button"
                  key={color.hex}
                  title={color.name}
                  aria-label={`Seleccionar color ${color.name}`}
                  disabled={isConfirming}
                  onClick={() =>
                    chooseColor(
                      color.hex,
                    )
                  }
                  className={`h-9 w-9 rounded-full border-2 ${
                    colorHex ===
                    color.hex
                      ? "border-brand-primary ring-2 ring-brand-primary-soft"
                      : "border-slate-300"
                  }`}
                  style={{
                    backgroundColor:
                      color.hex,
                  }}
                />
              ))}
            </div>
          </div>
        ) : null}

        {!showCombinations && <div className="mt-6">
          <p className="mb-3 text-sm font-semibold">
            Talla
          </p>

          <div className="flex flex-wrap gap-2">
            {sizes.map((variant) => (
              <button
                type="button"
                key={variant.id}
                disabled={isConfirming}
                onClick={() => {
                  setVariantId(
                    variant.id,
                  );
                  setQuantity(1);
                }}
                className={`h-12 min-w-12 rounded-lg border-2 bg-white px-3 text-sm font-medium transition ${
                  variantId ===
                  variant.id
                    ? "border-slate-950 text-slate-950 shadow-sm"
                    : "border-slate-400 text-slate-700 hover:border-slate-700"
                } disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400`}
              >
                {variant.size}
              </button>
            ))}
          </div>
        </div>}

        <div className="mt-6">
          <p className="mb-3 text-sm font-semibold">
            Cantidad
          </p>

          <div className="inline-flex h-11 items-center overflow-hidden rounded-md border border-slate-300 bg-slate-50">
            <button
              type="button"
              disabled={
                quantity <= 1 ||
                isConfirming
              }
              onClick={() =>
                setQuantity(
                  (value) =>
                    Math.max(
                      1,
                      value - 1,
                    ),
                )
              }
              aria-label="Disminuir cantidad"
              className="flex h-full w-11 items-center justify-center disabled:opacity-30"
            >
              <Minus className="h-4 w-4" />
            </button>

            <span className="min-w-10 text-center text-sm font-semibold">
              {quantity}
            </span>

            <button
              type="button"
              disabled={
                !selectedVariant ||
                quantity >=
                  selectedVariant.stock ||
                isConfirming
              }
              onClick={() =>
                setQuantity(
                  (value) =>
                    Math.min(
                      selectedVariant?.stock ?? 1,
                      value + 1,
                    ),
                )
              }
              aria-label="Aumentar cantidad"
              className="flex h-full w-11 items-center justify-center disabled:opacity-30"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          {selectedVariant ? (
            <p className="mt-2 text-xs text-slate-500">
              Máximo{" "}
              {selectedVariant.stock}{" "}
              unidades
            </p>
          ) : null}
        </div>

        <button
          type="button"
          disabled={
            !selectedVariant ||
            isConfirming
          }
          onClick={() => {
            if (selectedVariant) {
              void onConfirm(
                selectedVariant,
                quantity,
              );
            }
          }}
          className="mt-7 h-12 w-full rounded-lg bg-brand-primary font-semibold text-brand-text-claro transition hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {isConfirming
            ? pendingLabel
            : confirmLabel}
        </button>
      </section>
    </div>
  );
}
