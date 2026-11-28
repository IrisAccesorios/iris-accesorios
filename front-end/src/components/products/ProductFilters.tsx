"use client";

import { PRODUCTS_PER_PAGE } from "@/constants/product-pagination";
import { findIrisColor, splitIrisDetails } from "@/lib/iris-colors";
import {
  buildProductQuery,
  clearProductFilters,
  hasProductFilters,
  IRIS_FILTER_GROUPS,
  type IrisFilterKey,
  type IrisOptionsResult,
  type IrisSelections,
  type ProductFilterValues,
} from "@/lib/product-filters";
import { useRouter } from "next/navigation";
import { Suspense, use, useOptimistic, useTransition } from "react";
function IrisFields({
  request,
  selected,
  swatches,
  onToggle,
}: {
  request: Promise<IrisOptionsResult>;
  selected: IrisSelections;
  swatches: ProductFilterValues["irisSwatches"];
  onToggle: (key: IrisFilterKey, codes: string[], swatch?: string, isActive?: boolean) => void;
}) {
  const { options, hasError } = use(request);
  const hasOptions = IRIS_FILTER_GROUPS.some(({ key }) => options[key]?.length);

  return (
    <>
      {hasError ? (
        <p role="status" className="mt-3 text-sm text-slate-600">No se pudieron cargar los filtros de joyería.</p>
      ) : !hasOptions && (
        <p role="status" className="mt-3 text-sm text-slate-600">El catálogo aún no tiene opciones de joyería disponibles.</p>
      )}
      {IRIS_FILTER_GROUPS.map(({ key, label }) => {
        const available = options[key] ?? [];
        const checked = new Set(selected[key].map((code) => code.toUpperCase()));
        // Las selecciones de un enlace aún se pueden quitar si la opción deja de estar disponible.
        const retained = selected[key].filter((code) =>
          !available.some((option) => option.code.toUpperCase() === code.toUpperCase()),
        );
        const values = [...available, ...retained.map((code) => ({ code, label: code }))];
        const colors = new Map<string, { label: string; hex?: string; codes: string[] }>();
        if (key !== "material") {
          for (const option of values) {
            const parts = key === "color_detail" ? splitIrisDetails(option.label) : [option.label];
            for (const part of parts.length ? parts : [option.label]) {
              const color = findIrisColor(part);
              const hex = color?.hex ?? (/^#[\da-f]{6}$/i.test(part) ? part.toUpperCase() : undefined);
              const label = color?.label ?? part;
              const id = (hex ?? label).toLowerCase();
              const swatch = colors.get(id) ?? { label, hex, codes: [] };
              if (!swatch.codes.includes(option.code)) swatch.codes.push(option.code);
              colors.set(id, swatch);
            }
          }
        }
        const matchingColors = [...colors.values()].filter(({ codes }) =>
          checked.size === new Set(codes.map((code) => code.toUpperCase())).size &&
          codes.every((code) => checked.has(code.toUpperCase())),
        );
        const requestedColor = key === "material" ? undefined : swatches?.[key];
        const selectedColor = matchingColors.find(({ label }) => label === requestedColor)?.label ?? matchingColors[0]?.label;
        return (
          <fieldset key={key} className="min-w-0 py-2 lg:py-4 [&+fieldset]:border-t [&+fieldset]:border-slate-300">
            <legend className="sr-only">{label}</legend>
            <p aria-hidden="true" className="text-sm font-medium">{label}</p>
            <div className={`mt-1 flex flex-wrap gap-2 empty:mt-0 lg:mt-2 ${key === "material" ? "lg:flex-col" : ""}`}>
              {key === "material" ? values.map((option) => (
                <label key={option.code} className="flex min-h-8 cursor-pointer items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={checked.has(option.code.toUpperCase())}
                    onChange={() => onToggle(key, [option.code])}
                    className="size-4 shrink-0 rounded border-[#9ca3af] accent-black"
                  />
                  <span className="wrap-anywhere">{option.label}</span>
                </label>
              )) : [...colors.values()].map(({ label, hex, codes }) => (
                <button
                  key={label}
                  type="button"
                  aria-label={label}
                  aria-pressed={selectedColor === label}
                  title={label}
                  onClick={() => onToggle(key, codes, label, selectedColor === label)}
                  className="grid min-h-10 min-w-10 place-items-center rounded-full border border-transparent px-1 text-xs hover:border-brand-border focus-visible:outline-2 focus-visible:outline-brand-primary aria-pressed:border-brand-primary"
                >
                  {hex ? <span aria-hidden="true" className="size-7 rounded-full border border-black/20" style={{ backgroundColor: hex }} /> : label}
                </button>
              ))}
            </div>
          </fieldset>
        );
      })}
    </>
  );
}

export default function ProductFilters({
  initialFilters,
  irisOptions,
}: {
  initialFilters: ProductFilterValues;
  irisOptions: Promise<IrisOptionsResult>;
}) {
  const router = useRouter();
  const [filters, setFilters] = useOptimistic(initialFilters);
  const [isPending, startTransition] = useTransition();
  function applyFilters(next: ProductFilterValues) {
    const query = buildProductQuery(next, { page: 1, limit: PRODUCTS_PER_PAGE });
    startTransition(() => {
      setFilters(next);
      router.push(`/productos?${query}`, { scroll: false });
    });
  }

  function toggleIrisFilter(key: IrisFilterKey, codes: string[], swatch?: string, isActive = false) {
    const selected = filters.iris[key];
    const normalizedCodes = new Set(codes.map((code) => code.toUpperCase()));
    const matches = (value: string) => normalizedCodes.has(value.toUpperCase());
    const values = key === "material"
      ? selected.some(matches) ? selected.filter((value) => !matches(value)) : [...selected, ...codes]
      : isActive ? [] : codes;
    applyFilters({
      ...filters,
      iris: { ...filters.iris, [key]: values },
      irisSwatches: key === "material" ? filters.irisSwatches : {
        ...filters.irisSwatches,
        [key]: isActive ? undefined : swatch,
      },
    });
  }

  return (
    <aside
      id="product-filters"
      aria-labelledby="product-filters-title"
      className="min-w-0 self-start rounded-md border border-[#eef0f4] bg-white px-4 py-3 lg:sticky lg:top-[165px] lg:max-h-[calc(100dvh-165px)] lg:overflow-y-auto lg:overscroll-contain lg:py-6"
    >
      <h2 id="product-filters-title" className="mb-2 text-sm font-semibold lg:mb-3 lg:font-medium lg:uppercase">
        Filtros:
      </h2>

      {hasProductFilters(filters) && (
        <button type="button" onClick={() => applyFilters(clearProductFilters(filters))} className="text-sm underline underline-offset-4">
          Limpiar filtros
        </button>
      )}
      <span role="status" className="sr-only">{isPending ? "Actualizando productos..." : ""}</span>

      <Suspense fallback={<p role="status" className="mt-3 text-sm text-slate-600">Cargando filtros de joyería...</p>}>
        <IrisFields request={irisOptions} selected={filters.iris} swatches={filters.irisSwatches} onToggle={toggleIrisFilter} />
      </Suspense>
    </aside>
  );
}
