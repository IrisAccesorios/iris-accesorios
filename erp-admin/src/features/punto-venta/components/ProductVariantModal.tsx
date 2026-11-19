"use client";

import { useEffect, useMemo, useState } from "react";

import { getPuntoVentaProductVariants } from "../services/punto-venta.service";

import type {
  CartLine,
  PuntoVentaProduct,
  PuntoVentaProductVariant,
} from "../types/punto-venta.types";

interface ProductVariantModalProps {
  readonly product: PuntoVentaProduct | null;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onAddToCart: (line: CartLine) => void;
}

const EMPTY_VARIANTS: readonly PuntoVentaProductVariant[] = [];

function getAttributeValue(
  variant: PuntoVentaProductVariant,
  names: readonly string[],
): string {
  for (const name of names) {
    const normalizedName = name.toLowerCase();

    const entry = Object.entries(variant.attributes).find(
      ([key]) => key.toLowerCase() === normalizedName,
    );

    if (entry?.[1]) {
      return entry[1];
    }
  }

  return "";
}

function getColorValue(color: string): string {
  const normalizedColor = color.trim().toLowerCase();

  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(normalizedColor)) {
    return normalizedColor;
  }

  const colorValues: Record<string, string> = {
    blanco: "#FFFFFF",
    negro: "#1D2939",
    gris: "#98A2B3",
    grisoscuro: "#475467",
    rojo: "#F04438",
    azul: "#3B5BDB",
    verde: "#12B76A",
    amarillo: "#F79009",
    naranja: "#F97316",
    rosa: "#F2A7B5",
    rosado: "#F2A7B5",
    morado: "#9B51E0",
    purpura: "#9B51E0",
    cafe: "#8B5E3C",
  };

  return colorValues[
    normalizedColor.replace(/\s+/g, "")
  ] ?? "#D0D5DD";
}

export function ProductVariantModal({
  product,
  open,
  onClose,
  onAddToCart,
}: ProductVariantModalProps) {
  const [selectedColor, setSelectedColor] = useState("");
  const [selectedSize, setSelectedSize] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [liveVariants, setLiveVariants] = useState<
    readonly PuntoVentaProductVariant[] | null
  >(null);
  const [variantsLoading, setVariantsLoading] = useState(false);
  const [variantsError, setVariantsError] = useState<string | null>(null);

  const variants = liveVariants ?? product?.variants ?? EMPTY_VARIANTS;

  useEffect(() => {
    if (!open || !product) {
      return;
    }

    setSelectedColor("");
    setSelectedSize("");
    setQuantity(1);
    setLiveVariants(null);
    setVariantsError(null);

    let active = true;
    setVariantsLoading(true);
    void getPuntoVentaProductVariants(product.id)
      .then((response) => {
        if (active) {
          setLiveVariants(response);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setVariantsError(
            error instanceof Error
              ? error.message
              : "No se pudieron actualizar las variantes.",
          );
        }
      })
      .finally(() => {
        if (active) {
          setVariantsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [open, product]);

  const colors = useMemo(() => {
    if (!product) {
      return [];
    }

    return Array.from(
      new Set(
        variants
          .map((variant) =>
            getAttributeValue(variant, ["color"]),
          )
          .filter(Boolean),
      ),
    );
  }, [product, variants]);

  const sizes = useMemo(() => {
    if (!product) {
      return [];
    }

    return Array.from(
      new Set(
        variants
          .map((variant) =>
            getAttributeValue(variant, [
              "size",
              "talla",
            ]),
          )
          .filter(Boolean),
      ),
    );
  }, [product, variants]);

  const selectedVariant = useMemo(() => {
    if (
      !product ||
      (colors.length > 0 && !selectedColor) ||
      (sizes.length > 0 && !selectedSize)
    ) {
      return null;
    }

    return (
      variants.find((variant) => {
        const variantColor = getAttributeValue(variant, ["color"]);
        const variantSize = getAttributeValue(variant, ["size", "talla"]);

        return (
          (!selectedColor || variantColor === selectedColor) &&
          (!selectedSize || variantSize === selectedSize)
        );
      }) ?? null
    );
  }, [
    product,
    colors.length,
    sizes.length,
    selectedColor,
    selectedSize,
    variants,
  ]);

  const isColorAvailable = (color: string) => {
    if (!product) {
      return false;
    }

    return variants.some((variant) => {
      const variantColor = getAttributeValue(
        variant,
        ["color"],
      );

      if (variantColor !== color) {
        return false;
      }

      if (!selectedSize) {
        return variant.stock > 0;
      }

      const variantSize = getAttributeValue(
        variant,
        ["size", "talla"],
      );

      return (
        variantSize === selectedSize &&
        variant.stock > 0
      );
    });
  };

  const isSizeAvailable = (size: string) => {
    if (!product) {
      return false;
    }

    return variants.some((variant) => {
      const variantSize = getAttributeValue(
        variant,
        ["size", "talla"],
      );

      if (variantSize !== size) {
        return false;
      }

      if (!selectedColor) {
        return variant.stock > 0;
      }

      const variantColor = getAttributeValue(
        variant,
        ["color"],
      );

      return (
        variantColor === selectedColor &&
        variant.stock > 0
      );
    });
  };

  useEffect(() => {
    if (!selectedVariant) {
      setQuantity(1);
      return;
    }

    if (quantity > selectedVariant.stock) {
      setQuantity(
        Math.max(1, selectedVariant.stock),
      );
    }
  }, [selectedVariant, quantity]);

  if (!open || !product) {
    return null;
  }

  const availableUnits =
    selectedVariant?.stock ?? 0;

  const unitPrice =
    selectedVariant?.price ?? product.price;

  const subtotal = unitPrice * quantity;

  const canAdd =
    selectedVariant !== null &&
    selectedVariant.stock > 0 &&
    quantity > 0 &&
    quantity <= selectedVariant.stock;

  const decreaseQuantity = () => {
    setQuantity((current) =>
      Math.max(1, current - 1),
    );
  };

  const increaseQuantity = () => {
    if (!selectedVariant) {
      return;
    }

    setQuantity((current) =>
      Math.min(
        selectedVariant.stock,
        current + 1,
      ),
    );
  };

  const handleColorChange = (color: string) => {
    setSelectedColor(color);
    setQuantity(1);

    if (
      selectedSize &&
      !isSizeAvailableForColor(color, selectedSize)
    ) {
      setSelectedSize("");
    }
  };

  const isSizeAvailableForColor = (
    color: string,
    size: string,
  ) => {
    if (!product) {
      return false;
    }

    return variants.some((variant) => {
      const variantColor = getAttributeValue(
        variant,
        ["color"],
      );

      const variantSize = getAttributeValue(
        variant,
        ["size", "talla"],
      );

      return (
        variantColor === color &&
        variantSize === size &&
        variant.stock > 0
      );
    });
  };

  const handleAddToCart = () => {
    if (!selectedVariant || !canAdd) {
      return;
    }

    onAddToCart({
      id: `${product.id}-${selectedVariant.id}`,
      itemId: product.id,
      variantId: selectedVariant.id,
      type: "PRODUCT",
      name: `${product.name} - ${selectedVariant.name}`,
      quantity,
      unitPrice: selectedVariant.price,
      subtotal,
      stock: selectedVariant.stock,
      attributes: selectedVariant.attributes,
    });

    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/45 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-variant-title"
        className="max-h-[92vh] w-full max-w-[465px] overflow-y-auto rounded-2xl bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pb-4 pt-5">
          <h2
            id="product-variant-title"
            className="text-base font-bold text-[#182230]"
          >
            Seleccionar variante
          </h2>

          <button
            type="button"
            onClick={onClose}
            className="grid size-8 place-items-center rounded-full text-xl leading-none text-[#667085] hover:bg-[#F2F4F7]"
            aria-label="Cerrar"
          >
            ×
          </button>
        </div>

        <div className="px-6 pb-6">
          {variantsLoading && (
            <p className="mb-3 text-xs text-[#667085]">Actualizando existencias...</p>
          )}
          {variantsError && (
            <p className="mb-3 rounded-lg bg-[#FFFAEB] p-2 text-xs text-[#B54708]">
              Se muestran las últimas existencias disponibles. {variantsError}
            </p>
          )}
          {/* Product summary */}
          <div className="flex items-center gap-3 rounded-xl border border-[#EAECF0] bg-white p-3">
            <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#F2F4F7]">
              {product.imageUrl ? (
                <img
                  src={product.imageUrl}
                  alt={product.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-2xl">
                  🛍️
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-[#182230]">
                {product.name}
              </p>

              <p className="mt-0.5 text-xs text-[#98A2B3]">
                {product.sku || "Sin SKU"}
              </p>
            </div>

            <span className="shrink-0 text-sm font-bold text-brand-primary">
              ${unitPrice.toFixed(2)}
            </span>
          </div>

          {/* Color */}
          {colors.length > 0 && (
            <div className="mt-6">
              <p className="mb-3 text-xs font-medium text-[#344054]">
                Color
              </p>

              <div className="flex flex-wrap gap-5">
                {colors.map((color) => {
                  const selected =
                    selectedColor === color;

                  const available =
                    isColorAvailable(color);

                  return (
                    <button
                      key={color}
                      type="button"
                      disabled={!available}
                      onClick={() =>
                        handleColorChange(color)
                      }
                      className="flex flex-col items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-40"
                      aria-pressed={selected}
                    >
                      <span
                        className={`grid size-10 place-items-center rounded-full border ${
                          selected
                            ? "border-[#182230] ring-2 ring-[#182230] ring-offset-2"
                            : "border-[#D0D5DD]"
                        }`}
                      >
                        <span
                          className="size-8 rounded-full border border-black/10"
                          style={{ backgroundColor: getColorValue(color) }}
                        />
                      </span>

                      <span
                        className={`text-[11px] ${
                          selected
                            ? "font-semibold text-[#182230]"
                            : "font-normal text-[#667085]"
                        }`}
                      >
                        {color}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Size */}
          {sizes.length > 0 && (
            <div className="mt-6">
              <p className="mb-3 text-xs font-medium text-[#344054]">
                Talla
              </p>

              <div className="flex flex-wrap gap-2">
                {sizes.map((size) => {
                  const selected =
                    selectedSize === size;

                  const available =
                    isSizeAvailable(size);

                  return (
                    <button
                      key={size}
                      type="button"
                      disabled={!available}
                      onClick={() => {
                        setSelectedSize(size);
                        setQuantity(1);
                      }}
                      className={`min-w-12 rounded-lg border px-4 py-2 text-xs font-medium transition-colors ${
                        selected
                          ? "border-brand-primary bg-brand-primary text-white"
                          : available
                            ? "border-[#D0D5DD] bg-white text-[#344054] hover:border-[#98A2B3]"
                            : "cursor-not-allowed border-[#EAECF0] bg-[#F9FAFB] text-[#98A2B3] line-through"
                      }`}
                      aria-pressed={selected}
                    >
                      {size}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity + availability */}
          <div className="mt-6 flex items-end justify-between gap-4">
            <div>
              <p className="mb-2 text-xs font-medium text-[#344054]">
                Cantidad
              </p>

              <div className="flex h-9 overflow-hidden rounded-lg border border-[#D0D5DD]">
                <button
                  type="button"
                  onClick={decreaseQuantity}
                  disabled={
                    !selectedVariant ||
                    quantity <= 1
                  }
                  className="grid w-9 place-items-center text-base text-[#344054] hover:bg-[#F2F4F7] disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Disminuir cantidad"
                >
                  −
                </button>

                <span className="grid min-w-10 place-items-center border-x border-[#D0D5DD] text-xs font-semibold text-[#344054]">
                  {quantity}
                </span>

                <button
                  type="button"
                  onClick={increaseQuantity}
                  disabled={
                    !selectedVariant ||
                    quantity >= availableUnits
                  }
                  className="grid w-9 place-items-center text-base text-[#344054] hover:bg-[#F2F4F7] disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Aumentar cantidad"
                >
                  +
                </button>
              </div>
            </div>

            <div className="pb-1 text-right">
              <p className="text-[11px] text-[#98A2B3]">
                Disponibles:
              </p>

              <p className="mt-0.5 text-[11px] text-[#667085]">
                {selectedVariant
                  ? `${availableUnits} unidades en talla ${selectedSize} · ${selectedColor}`
                  : "Selecciona color y talla"}
              </p>
            </div>
          </div>

          {/* Subtotal */}
          <div className="mt-6 flex items-center justify-between border-t border-[#EAECF0] pt-4">
            <span className="text-xs text-[#667085]">
              Subtotal
            </span>

            <span className="text-base font-bold text-[#182230]">
              ${subtotal.toFixed(2)}
            </span>
          </div>

          {/* Add button */}
          <button
            type="button"
            onClick={handleAddToCart}
            disabled={!canAdd}
            className="mt-4 h-11 w-full rounded-lg bg-brand-primary text-xs font-semibold text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:bg-[#98A2B3]"
          >
            Agregar al carrito
          </button>
        </div>
      </div>
    </div>
  );
}


