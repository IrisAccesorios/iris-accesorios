"use client";

import {
  useEffect,
  useRef,
} from "react";

import {
  formatCurrency,
} from "@/utils/formatCurrency";

import {
  ProductBasicInformation,
} from "./ProductBasicInformation";

import {
  ProductDiscountCard,
} from "./ProductDiscountCard";

import {
  ProductGallery,
} from "./ProductGallery";

import {
  ProductTags,
} from "./ProductTags";

import type {
  ProductDetail,
} from "@/features/productos/types";

interface ProductPreviewProps {
  product:
    ProductDetail;

  onClose:
    () => void;

  onEdit:
    () => void;
}

export function ProductPreview({
  product,
  onClose,
  onEdit,
}: ProductPreviewProps) {
  const containerRef =
    useRef<HTMLDivElement>(
      null,
    );

  useEffect(() => {
    const previouslyFocused =
      document.activeElement;

    containerRef.current?.focus();

    const handleKeyDown = (
      event: KeyboardEvent,
    ): void => {
      if (
        event.key ===
        "Escape"
      ) {
        event.preventDefault();

        onClose();
      }
    };

    document.addEventListener(
      "keydown",
      handleKeyDown,
    );

    return () => {
      document.removeEventListener(
        "keydown",
        handleKeyDown,
      );

      if (
        previouslyFocused instanceof
        HTMLElement
      ) {
        previouslyFocused.focus();
      }
    };
  }, [
    onClose,
  ]);

  const hasDiscount =
    product.discount !==
      null &&
    product.discount > 0;

  const inventory =
    product.inventory;

  const category =
    inventory?.category?.name ??
    "Sin categoría";

  const stock =
    inventory?.totalStock ??
    0;

  const inventoryStatus =
    inventory?.status;

  const stockLabel =
    !inventory
      ? "Sin información"
      : inventoryStatus ===
          "OUT_OF_STOCK"
        ? "Sin stock"
        : inventoryStatus ===
            "LOW_STOCK"
          ? "Stock bajo"
          : "En stock";

  return (
    <div
      ref={
        containerRef
      }
      tabIndex={
        -1
      }
      aria-labelledby="product-preview-title"
      className="rounded-xl border border-gray-300 bg-white p-5 outline-none md:p-8"
    >
      <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
        <ProductGallery
          images={
            product.images
          }
          productName={
            product.commercialName
          }
        />

        <section>
          <h2
            id="product-preview-title"
            className="break-words text-xl font-semibold text-gray-900"
          >
            {
              product.commercialName
            }
          </h2>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <span
              className="inline-flex min-h-9 max-w-[180px] items-center truncate rounded-md bg-[#F2F5FC] px-3 py-2 text-xs text-gray-600"
              title={
                category
              }
            >
              {
                category
              }
            </span>
          </div>

          <div className="mt-6">
            <p className="text-3xl font-semibold text-brand-primary">
              {formatCurrency(
                hasDiscount
                  ? product.effectivePrice
                  : product.salePrice,
              )}
            </p>
          </div>

          <span
            className={`mt-5 inline-flex min-h-9 items-center rounded-md px-3 py-2 text-sm font-medium ${
              !inventory
                ? "bg-gray-100 text-gray-600"
                : inventoryStatus ===
                    "OUT_OF_STOCK"
                  ? "bg-red-100 text-red-700"
                  : inventoryStatus ===
                      "LOW_STOCK"
                    ? "bg-yellow-100 text-yellow-700"
                    : "bg-[rgba(52,198,29,0.20)] text-green-700"
            }`}
          >
            {
              stockLabel
            }
          </span>

          <hr className="my-5 border-gray-300" />

          <section>
            <h3 className="text-sm font-semibold text-gray-900">
              Descripción
            </h3>

            <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-gray-700">
              {product.description
                ?.trim() ||
                "Sin descripción"}
            </p>
          </section>

          <section className="mt-10">
            <h3 className="text-sm font-semibold text-gray-900">
              Etiquetas
            </h3>

            <div className="mt-5">
              <ProductTags
                tags={
                  product.tags
                }
              />
            </div>
          </section>
        </section>
      </div>

      <div className="my-10 border-t border-gray-300" />

      <div className="grid gap-8 lg:grid-cols-2 lg:divide-x lg:divide-gray-300">
        <div className="lg:pr-8">
          <ProductBasicInformation
            category={
              category
            }
            salePrice={
              product.salePrice
            }
            stock={
              stock
            }
            stockLabel={
              stockLabel
            }
          />
        </div>

        <div className="lg:pl-8">
          {product.discount !==
            null &&
          product.discount >
            0 ? (
            <ProductDiscountCard
              salePrice={
                product.salePrice
              }
              discount={
                product.discount
              }
              effectivePrice={
                product.effectivePrice
              }
            />
          ) : (
            <div>
              <h3 className="text-lg font-semibold text-gray-900">
                Información de descuento
              </h3>

              <p className="mt-4 text-sm text-gray-500">
                Este producto no tiene un descuento activo.
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="mt-10 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={
            onClose
          }
          className="min-w-36 rounded-md border border-brand-primary px-6 py-2 text-sm font-medium text-brand-primary shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-primary/5 hover:shadow-md active:translate-y-0 active:scale-[0.98] active:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none"
        >
          Cerrar
        </button>

        <button
          type="button"
          onClick={
            onEdit
          }
          className="min-w-36 rounded-md bg-brand-primary px-6 py-2 text-sm font-medium text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-primary-hover hover:shadow-md active:translate-y-0 active:scale-[0.98] active:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none"
        >
          Editar
        </button>
      </div>
    </div>
  );
}
