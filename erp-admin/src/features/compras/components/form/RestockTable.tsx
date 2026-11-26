"use client";

import { Trash2 } from "lucide-react";

import type { PurchaseCatalog, PurchaseVariantErrors, PurchaseVariantField, RestockSize } from "../../types/purchase-variant.types";
import { IRIS_ATTRIBUTES, LEGACY_ATTRIBUTES } from "../../utils/purchase-variants";
import { ColorHexInput } from "./ColorHexInput";

export type { RestockSize } from "../../types/purchase-variant.types";

type RestockTableProps = {
  rows: RestockSize[];
  catalogContext: PurchaseCatalog;
  onChange: (id: string, field: PurchaseVariantField, value: string) => void;
  onRemoveNew: (id: string) => void;
  errors?: Record<string, PurchaseVariantErrors>;
};

const labels = { size: "Talla", color: "Color", material: "Material", colorBase: "Color base", colorDetail: "Color detalle" };
const inputClass = "h-8 w-full rounded border border-[#AEB1B8] bg-white px-2 outline-none focus:border-brand-primary";

export function RestockTable({ rows, catalogContext, onChange, onRemoveNew, errors }: RestockTableProps) {
  const attributes = catalogContext === "b" ? IRIS_ATTRIBUTES : LEGACY_ATTRIBUTES;

  return (
    <div className="w-full overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left text-sm">
        <thead className="bg-brand-secondary text-[#202124]">
          <tr>
            {["Variante", "Stock físico", "Reservado", "Disponible", "Cantidad a agregar", "Costo unitario", ""].map((label) => (
              <th key={label || "actions"} scope="col" className="border-b border-brand-background px-3 py-2.5 font-semibold">
                {label || <span className="sr-only">Acciones</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="bg-[#F7F7F8]">
          {rows.map((row, index) => {
            const variantLabel = row.sku || `variante ${index + 1}`;
            const rowErrors = errors?.[row.id];
            const errorId = `restock-${row.id}-error`;
            const errorText = rowErrors && Object.values(rowErrors).join(" ");
            return (
              <tr key={row.id} className="border-b border-white align-top last:border-b-0">
                <td className="min-w-44 space-y-1 px-3 py-2.5">
                  {row.isNew ? attributes.map((field) => (
                    <label key={field} className="block text-xs font-medium">
                      {labels[field]}
                      {field === "color" ? (
                        <ColorHexInput ariaLabel={`Color de ${variantLabel}`} value={row.color ?? ""} onChange={(color) => onChange(row.id, "color", color)} />
                      ) : (
                        <input
                          value={row[field] ?? ""}
                          aria-invalid={Boolean(rowErrors?.[field])}
                          aria-describedby={rowErrors?.[field] ? errorId : undefined}
                          onChange={(event) => onChange(row.id, field, event.target.value)}
                          className={inputClass}
                        />
                      )}
                    </label>
                  )) : (
                    <ul>
                      {row.sku && <li className="font-semibold">{row.sku}</li>}
                      {[...IRIS_ATTRIBUTES, ...LEGACY_ATTRIBUTES].filter((field) => row[field]?.trim()).map((field) => (
                        <li key={field} className="wrap-anywhere">{labels[field]}: {row[field]}</li>
                      ))}
                    </ul>
                  )}
                  {errorText && <p id={errorId} role="alert" className="text-xs text-red-600">{errorText}</p>}
                </td>
                <td className="px-3 py-2.5 text-center">{row.physicalStock ?? "—"}</td>
                <td className="px-3 py-2.5 text-center">{row.reservedStock ?? "—"}</td>
                <td className="px-3 py-2.5 text-center">{row.availableStock ?? "—"}</td>
                <td className="px-3 py-2.5">
                  <input
                    aria-label={`Cantidad a reabastecer de ${variantLabel}`}
                    type="number" min={0} step={1} value={row.quantity}
                    aria-invalid={Boolean(rowErrors?.quantity)}
                    aria-describedby={rowErrors?.quantity ? errorId : undefined}
                    onChange={(event) => onChange(row.id, "quantity", event.target.value)}
                    className={`max-w-28 ${inputClass}`}
                  />
                </td>
                <td className="px-3 py-2.5">
                  <input
                    aria-label={`Costo unitario de ${variantLabel}`}
                    type="number" min={0} step="0.01" value={row.unitCost}
                    aria-invalid={Boolean(rowErrors?.unitCost)}
                    aria-describedby={rowErrors?.unitCost ? errorId : undefined}
                    onChange={(event) => onChange(row.id, "unitCost", event.target.value)}
                    className={`max-w-28 ${inputClass}`}
                  />
                </td>
                <td className="px-2 py-2.5">
                  {row.isNew && (
                    <button type="button" aria-label={`Eliminar ${variantLabel}`} onClick={() => onRemoveNew(row.id)} className="inline-flex size-8 items-center justify-center rounded text-red-600 focus-visible:outline-2 focus-visible:outline-brand-primary">
                      <Trash2 aria-hidden="true" size={17} />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
