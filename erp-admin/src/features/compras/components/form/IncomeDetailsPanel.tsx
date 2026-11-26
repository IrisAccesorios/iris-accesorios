"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { AddedProduct } from "./AddedProductsTable";
import type { PurchaseVariantField, PurchaseVariantValue, RestockSize } from "../../types/purchase-variant.types";
import { purchaseVariantsSchema, restockRowsSchema } from "../../schemas/purchaseForm.schema";
import { addPurchaseRowError, type PurchaseRowErrors } from "../../utils/purchase-row-errors";
import { RestockTable } from "./RestockTable";
import { VariantRow } from "./VariantRow";

type IncomeDetailsPanelProps = {
  product: AddedProduct;
  onClose: () => void;
  onSave: (variants: PurchaseVariantValue[], restockRows?: RestockSize[]) => void;
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function IncomeDetailsPanel({
  product,
  onClose,
  onSave,
}: IncomeDetailsPanelProps) {
  const [variants, setVariants] = useState<PurchaseVariantValue[]>(() =>
    product.variants.map((variant) => ({ ...variant })),
  );
  const [restockRows, setRestockRows] = useState(() => product.restockRows?.map((row) => ({ ...row })));
  const [errors, setErrors] = useState<PurchaseRowErrors>(product.rowErrors ?? {});
  const [generalError, setGeneralError] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusFrame = window.requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLInputElement>("input")?.focus());

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [product, onClose]);

  const updateVariant = (
    id: string,
    field: PurchaseVariantField,
    value: string,
  ) => {
    const update = <T extends PurchaseVariantValue,>(rows: T[]) =>
      rows.map((variant) => variant.id === id ? { ...variant, [field]: value } : variant);
    if (restockRows) setRestockRows(update(restockRows));
    else setVariants(update(variants));
    setErrors((current) => ({ ...current, [id]: {} }));
  };

  const rows = restockRows ?? variants;
  const stockTotal = rows.reduce((sum, variant) => {
    const quantity = Number(variant.quantity);
    return Number.isFinite(quantity) && quantity >= 0 ? sum + quantity : sum;
  }, 0);

  function save() {
    const validation = restockRows
      ? restockRowsSchema(product.catalogContext).safeParse(restockRows)
      : purchaseVariantsSchema(product.catalogContext).safeParse(variants);
    if (validation.success) {
      onSave(rows, restockRows);
      return;
    }
    const fieldErrors: PurchaseRowErrors = {};
    const otherMessages: string[] = [];
    for (const { path: [index, field], message } of validation.error.issues) {
      const row = typeof index === "number" ? rows[index] : undefined;
      if (row) addPurchaseRowError(fieldErrors, row.id, field, message);
      else otherMessages.push(message);
    }
    setErrors(fieldErrors);
    setGeneralError(otherMessages.join(" "));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="income-details-title"
        aria-describedby="income-details-product"
        className="relative max-h-[calc(100dvh-2rem)] w-full max-w-[860px] overflow-y-auto rounded-[8px] bg-[#F5F7FA] px-5 py-5 shadow-xl"
      >
        <button
          type="button"
          aria-label="Cerrar detalles de ingreso"
          onClick={onClose}
          className="absolute right-4 top-4 rounded p-1 text-[#4A4A4A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
        >
          <X aria-hidden="true" size={20} />
        </button>
        <h2 id="income-details-title" className="pr-10 text-xl font-semibold">
          Detalles de Ingreso
        </h2>
        <p id="income-details-product" className="mt-1 text-sm text-[#4A4A4A]">
          {product.name}
        </p>

        <div className="mx-auto mt-4 w-full space-y-3">
          {restockRows ? (
            <RestockTable
              rows={restockRows}
              catalogContext={product.catalogContext}
              onChange={updateVariant}
              onRemoveNew={(id) => setRestockRows(restockRows.filter((row) => row.id !== id))}
              errors={errors}
            />
          ) : variants.map((variant) => (
            <VariantRow
              key={variant.id}
              value={variant}
              catalogContext={product.catalogContext}
              onChange={updateVariant}
              onRemove={variants.length > 1 ? (id) => setVariants(variants.filter((row) => row.id !== id)) : undefined}
              errors={errors[variant.id]}
            />
          ))}
        </div>
        {generalError && <p role="alert" className="mt-2 text-sm text-red-600">{generalError}</p>}

        <div className="mt-4 text-center">
          <p className="text-sm font-semibold">STOCK TOTAL</p>
          <output aria-label="Stock total" className="mt-1 block text-lg font-bold">
            {stockTotal}
          </output>
        </div>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={save}
            className="h-9 rounded-[5px] bg-brand-primary px-6 text-sm font-semibold text-brand-text-claro transition-colors hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
          >
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}
