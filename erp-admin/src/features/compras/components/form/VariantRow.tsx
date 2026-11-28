"use client";

import { Plus, Trash2 } from "lucide-react";
import { useId } from "react";
import type { VariantAttributes } from "@/types/variant-attributes.types";

import { ColorHexInput } from "./ColorHexInput";
import { IrisColorPicker } from "./IrisColorPicker";
import type { PurchaseCatalog, PurchaseVariantErrors, PurchaseVariantField, PurchaseVariantValue } from "../../types/purchase-variant.types";

export interface VariantRowProps {
  value: PurchaseVariantValue;
  catalogContext: PurchaseCatalog;
  sharedMaterial?: boolean;
  inventoryVariant?: VariantAttributes;
  onChange: (id: string, field: PurchaseVariantField, value: string) => void;
  onAdd?: () => void;
  onRemove?: (id: string) => void;
  showAddButton?: boolean;
  disabled?: boolean;
  errors?: PurchaseVariantErrors;
  className?: string;
}

type VariantInput = {
  name: PurchaseVariantField;
  label: string;
  inputWidth: string;
};

const numericFields: VariantInput[] = [
  { name: "quantity", label: "Cantidad:", inputWidth: "sm:w-[88px]" },
  { name: "unitCost", label: "Costo Unitario:", inputWidth: "sm:w-[104px]" },
];

const legacyFields: VariantInput[] = [
  { name: "size", label: "Talla:", inputWidth: "sm:w-[88px]" },
  ...numericFields,
  { name: "color", label: "Color:", inputWidth: "sm:w-[152px]" },
];

const irisFields: VariantInput[] = [
  { name: "material", label: "Material:", inputWidth: "" },
  { name: "colorBase", label: "Color base:", inputWidth: "" },
  { name: "colorDetail", label: "Color detalle:", inputWidth: "" },
  ...numericFields,
];

export function VariantRow({
  value,
  catalogContext,
  sharedMaterial = false,
  inventoryVariant,
  onChange,
  onAdd,
  onRemove,
  showAddButton = false,
  disabled = false,
  errors,
  className = "",
}: VariantRowProps) {
  const generatedId = useId();
  const isIris = catalogContext === "b";
  const fields = isIris ? irisFields.filter(({ name }) => !sharedMaterial || name !== "material") : legacyFields;
  const liveValues = inventoryVariant && fields.flatMap(({ name, label }) => {
    if (name === "quantity" || name === "unitCost") return [];
    const current = inventoryVariant[name];
    return current && current !== value[name] ? [`${label} ${current}`] : [];
  });

  return (
    <div
      className={`grid grid-cols-1 items-start gap-y-3 md:grid-cols-2 md:gap-x-4 ${sharedMaterial ? "max-w-[770px] lg:grid-cols-[1fr_1.45fr_0.65fr_0.9fr]" : isIris ? "xl:grid-cols-3" : "xl:grid-cols-[minmax(0,130px)_minmax(0,150px)_minmax(0,200px)_minmax(0,160px)]"} ${className}`}
    >
      {fields.map((field) => {
        const inputId = `${generatedId}-${field.name}`;
        const error = errors?.[field.name];
        const errorId = `${inputId}-error`;

        return (
          <div key={field.name} className="min-w-0">
            <div className={sharedMaterial ? "flex min-w-0 flex-col gap-1" : "flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center"}>
              <label id={`${inputId}-label`} htmlFor={inputId} className="shrink-0 text-sm font-medium text-[#4A4A4A]">
                {sharedMaterial && field.name === "colorDetail" ? "Color de pieza o detalle (opcional)" : field.label}
              </label>
              {field.name === "color" ? (
                <ColorHexInput
                  value={value.color ?? ""}
                  disabled={disabled}
                  ariaLabel="Color de la variante"
                  onChange={(color) => onChange(value.id, "color", color)}
                  className={`w-full ${field.inputWidth}`}
                />
              ) : sharedMaterial && (field.name === "colorBase" || field.name === "colorDetail") ? (
                <IrisColorPicker
                  id={inputId}
                  value={value[field.name] ?? ""}
                  multiple={field.name === "colorDetail"}
                  disabled={disabled}
                  errorId={error ? errorId : undefined}
                  onChange={(color) => onChange(value.id, field.name, color)}
                />
              ) : (
                <input
                  id={inputId}
                  type="text"
                  value={value[field.name] ?? ""}
                  disabled={disabled}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? errorId : undefined}
                  onChange={(event) => onChange(value.id, field.name, event.target.value)}
                  className={`h-8 w-full min-w-0 rounded-[4px] border border-[#878A92] bg-white px-2 text-sm text-[#202124] outline-none disabled:cursor-not-allowed disabled:bg-[#F7F7F8] disabled:opacity-60 focus:border-brand-primary focus:ring-1 focus:ring-brand-primary ${field.inputWidth}`}
                />
              )}
            </div>
            <div className={sharedMaterial ? "" : "min-h-10 pt-1"}>
              {error && (
                <p id={errorId} role="alert" className="text-xs leading-4 text-red-600">
                  {error}
                </p>
              )}
            </div>
          </div>
        );
      })}

      {errors?.row && <p role="alert" className="col-span-full text-xs text-red-600">{errors.row}</p>}
      {Boolean(liveValues?.length) && (
        <p className="col-span-full text-xs text-[#4A4A4A]">En inventario: {liveValues?.join(" · ")}</p>
      )}

      {showAddButton && onAdd && (
        <button
          type="button"
          aria-label={isIris ? "Agregar variante" : "Agregar otra talla"}
          disabled={disabled}
          onClick={onAdd}
          className={sharedMaterial ? "col-start-1 flex w-fit items-center gap-2 text-sm text-brand-primary hover:underline" : "flex size-7 items-center justify-center rounded-full border border-brand-primary bg-white text-brand-primary transition-colors hover:bg-brand-secondary disabled:cursor-not-allowed disabled:opacity-50 xl:col-start-1"}
        >
          <Plus aria-hidden="true" size={16} strokeWidth={2} />
          {sharedMaterial && "Agregar variante"}
        </button>
      )}
      {onRemove && (
        <button
          type="button"
          aria-label={`Eliminar variante ${(isIris ? value.colorDetail : value.size) || "sin nombre"}`}
          disabled={disabled}
          onClick={() => onRemove(value.id)}
          className="flex size-7 items-center justify-center rounded text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Trash2 aria-hidden="true" size={18} />
        </button>
      )}
    </div>
  );
}
