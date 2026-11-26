"use client";

import { useState } from "react";
import { ChevronDown, ShoppingBag } from "lucide-react";

import type { CheckoutPreviewResponse } from "@/types/checkout/checkout.types";

interface Props {
  preview: CheckoutPreviewResponse | null;
  items: CheckoutSummaryItem[];
  onContinue: () => void;
  previewError?: string;
}

export interface CheckoutSummaryItem {
  id: string;
  name: string;
  imageUrl?: string | null;
  quantity: number;
  total: number;
}

export default function CheckoutSummary({
  preview,
  items,
  onContinue,
  previewError,
}: Props) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <aside id="checkout-summary" tabIndex={-1} aria-label="Resumen del pedido" className="h-fit rounded-lg border border-gray-200 bg-white lg:sticky lg:top-24">
      <button
        type="button"
        onClick={() => setMobileOpen((value) => !value)}
        aria-expanded={mobileOpen}
        aria-controls="checkout-summary-panel"
        className="flex w-full items-center justify-between px-5 py-3 text-sm text-gray-500 lg:hidden"
      >
        Resumen

        <ChevronDown
          className={`h-4 w-4 transition-transform ${
            mobileOpen ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      <div
        id="checkout-summary-panel"
        className={`${
          mobileOpen ? "block" : "hidden"
        } border-t border-gray-100 px-5 py-5 lg:block lg:border-t-0`}
      >
        {items.length > 0 && (
          <ul className="mb-5 max-h-72 space-y-3 overflow-y-auto border-b border-gray-200 pb-5">
            {items.map((item) => (
              <li
                key={item.id}
                className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3"
              >
                <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-md bg-brand-surface-muted">
                  {item.imageUrl ? (
                    // Las imágenes del catálogo pueden ser locales o provenir del backend.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <ShoppingBag
                      className="h-6 w-6 text-gray-400"
                      aria-hidden="true"
                    />
                  )}
                </div>

                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-900">
                    {item.name}
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    Cantidad: {item.quantity}
                  </p>
                </div>

                <p className="text-sm font-semibold text-gray-900">
                  ${item.total.toFixed(2)}
                </p>
              </li>
            ))}
          </ul>
        )}

        <div className="rounded-md border border-gray-200 p-4">
          <p className="mb-4 text-sm font-semibold text-gray-800">
            Resumen del pedido
          </p>

          <dl className="flex flex-col gap-3 text-sm">
            <div className="flex justify-between text-gray-600">
              <dt>Subtotal</dt>
              <dd>${preview?.subtotal ?? "0.00"}</dd>
            </div>

            <div className="flex justify-between text-gray-600">
              <dt>Descuento</dt>
              <dd>-${preview?.discountTotal ?? "0.00"}</dd>
            </div>

            <div className="flex justify-between text-gray-600">
              <dt>Envío</dt>
              <dd>
                ${preview?.shippingTotal ?? "0.00"}
              </dd>
            </div>
          </dl>

          <div className="my-4 border-t border-gray-200" />

          <div className="flex justify-between text-sm font-semibold text-gray-900">
            <span>Total a pagar:</span>
            <span>${preview?.total ?? "0.00"}</span>
          </div>

          {preview?.freeShippingApplied && (
            <p className="mt-2 text-xs text-green-600">
              Envío gratis aplicado
            </p>
          )}

          {previewError && <p role="status" className="mt-2 text-xs text-red-600">{previewError}</p>}

          <button
            type="button"
            onClick={onContinue}
            className="mt-4 w-full rounded-md bg-brand-primary py-2.5 text-sm font-medium text-brand-text-claro transition hover:bg-brand-primary-hover"
          >
            Continuar
          </button>
        </div>
      </div>
    </aside>
  );
}
