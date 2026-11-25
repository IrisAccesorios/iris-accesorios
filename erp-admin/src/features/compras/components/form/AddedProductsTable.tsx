"use client";

import { Trash2 } from "lucide-react";

import type { PurchaseCatalog, PurchaseVariantValue } from "../../types/purchase-variant.types";
import type { RestockSize } from "./RestockTable";
import type { ProductGender } from "../../types/purchases.types";
import type { PurchaseRowErrors } from "../../utils/purchase-row-errors";

export type AddedProduct = {
  id: string;
  reference?: string;
  name: string;
  sku: string;
  invoiceFile: File | null;
  invoiceUrl?: string;
  supplierId: string;
  purchaseDate: string;
  variants: PurchaseVariantValue[];
  catalogContext: PurchaseCatalog;
  rowErrors?: PurchaseRowErrors;
  error?: string;
  quantity: number;
  unitCost: number;
  total: number;
  inventoryProductId?: string;
  category?: string;
  brand?: string;
  gender?: ProductGender | null;
  restockRows?: RestockSize[];
};

type AddedProductsTableProps = {
  products: AddedProduct[];
  onOpen: (productId: string, trigger: HTMLButtonElement) => void;
  onRemove: (productId: string, trigger: HTMLButtonElement) => void;
  onRegister: () => void;
  registerDisabled?: boolean;
  registerError?: string;
};

function formatMoney(value: number) {
  return value.toLocaleString("es-SV", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  });
}

export function AddedProductsTable({
  products,
  onOpen,
  onRemove,
  onRegister,
  registerDisabled = false,
  registerError,
}: AddedProductsTableProps) {
  return (
    <section aria-labelledby="added-products-title" className="mt-6">
      <h2 id="added-products-title" className="mb-3 text-base font-semibold">
        Detalle del ingreso (Productos añadidos)
      </h2>
      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[680px] border-collapse text-left text-sm">
          <thead className="bg-brand-secondary text-[#4A4A4A]">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Producto</th>
              <th scope="col" className="px-4 py-3 font-semibold">SKU</th>
              <th scope="col" className="px-4 py-3 text-center font-semibold">Cantidad</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">Costo Unit.</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">Total</th>
              <th scope="col" className="px-4 py-3 text-center font-semibold">
                <span className="sr-only">Acción de eliminar</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {products.length === 0 ? (
              <tr>
                <td colSpan={6} className="border-b border-[#E1E4E9] px-4 py-5 text-center text-[#4A4A4A]">
                  No hay productos añadidos.
                </td>
              </tr>
            ) : (
              products.map((product) => (
                <tr
                  key={product.id}
                  onClick={(event) => {
                    const trigger =
                      event.currentTarget.querySelector<HTMLButtonElement>(
                        "[data-detail-trigger]",
                      );
                    if (trigger) onOpen(product.id, trigger);
                  }}
                  className="cursor-pointer border-b border-[#E1E4E9]"
                >
                  <td className="p-0">
                    <button
                      data-detail-trigger
                      type="button"
                      className="w-full cursor-pointer px-4 py-3 text-left font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-primary"
                    >
                      {product.name}
                      {product.error && <span className="mt-1 block text-xs text-red-600">{product.error}</span>}
                    </button>
                  </td>
                  <td className="px-4 py-3">{product.sku}</td>
                  <td className="px-4 py-3 text-center">{product.quantity}</td>
                  <td className="px-4 py-3 text-right">{formatMoney(product.unitCost)}</td>
                  <td className="px-4 py-3 text-right">{formatMoney(product.total)}</td>
                  <td className="px-4 py-3 text-center">
                    <button
                      type="button"
                      aria-label={`Eliminar compra ${product.reference ?? product.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onRemove(product.id, event.currentTarget);
                      }}
                      className="inline-flex size-8 items-center justify-center rounded text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                    >
                      <Trash2 aria-hidden="true" size={18} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="mt-6 flex flex-col items-end">
        <button
          type="button"
          onClick={onRegister}
          disabled={registerDisabled}
          className="h-11 min-w-48 rounded-[5px] bg-brand-primary px-7 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
        >
          Registrar compra
        </button>
        <div className="min-h-6 pt-1">
          {registerError && (
            <p role="alert" className="text-sm text-red-600">
              {registerError}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
