"use client";

import { PRODUCTS_PER_PAGE } from "@/constants/product-pagination";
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
import { SlidersHorizontal, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { Suspense, use, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
function IrisFields({
  request,
  selected,
  onToggle,
}: {
  request: Promise<IrisOptionsResult>;
  selected: IrisSelections;
  onToggle: (key: IrisFilterKey, code: string) => void;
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
        return (
          <fieldset key={key} className="min-w-0 py-4 [&+fieldset]:border-t [&+fieldset]:border-slate-300">
            <legend className="sr-only">{label}</legend>
            <p aria-hidden="true" className="text-sm font-medium">{label}</p>
            <div className="mt-2 space-y-1">
              {values.map((option) => (
                <label key={option.code} className="flex min-h-8 cursor-pointer items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={checked.has(option.code.toUpperCase())}
                    onChange={() => onToggle(key, option.code)}
                    className="size-4 shrink-0 rounded border-[#9ca3af] accent-black"
                  />
                  <span className="wrap-anywhere">{option.label}</span>
                </label>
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
  const [mobileOpen, setMobileOpen] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (mobileOpen) closeButton.current?.focus();
  }, [mobileOpen]);

  function closeFilters() {
    setMobileOpen(false);
    openButton.current?.focus();
  }

  function applyFilters(next: ProductFilterValues) {
    const query = buildProductQuery(next, { page: 1, limit: PRODUCTS_PER_PAGE });
    startTransition(() => {
      setFilters(next);
      router.push(`/productos?${query}`, { scroll: false });
    });
  }

  function toggleIrisFilter(key: IrisFilterKey, code: string) {
    const selected = filters.iris[key];
    const matches = (value: string) => value.toUpperCase() === code.toUpperCase();
    const values = selected.some(matches) ? selected.filter((value) => !matches(value)) : [...selected, code];
    applyFilters({ ...filters, iris: { ...filters.iris, [key]: values } });
  }

  return (
    <div className="min-w-0 self-start lg:sticky lg:top-[165px]">
      <button
        ref={openButton}
        type="button"
        onClick={() => setMobileOpen(true)}
        aria-expanded={mobileOpen}
        aria-controls="product-filters"
        className="flex w-full items-center justify-center gap-2 border py-3 font-semibold lg:hidden"
      >
        <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />Filtros
      </button>
      <div
        className={`${mobileOpen ? "fixed inset-0 z-[70] bg-black/30" : "hidden"} lg:static lg:block lg:bg-transparent`}
        onMouseDown={(event) => {
          if (mobileOpen && event.target === event.currentTarget) closeFilters();
        }}
        onKeyDown={(event) => {
          if (mobileOpen && event.key === "Escape") closeFilters();
        }}
      >
        <aside
          id="product-filters"
          aria-labelledby="product-filters-title"
          className="ml-auto h-full w-[min(90vw,360px)] overflow-y-auto overscroll-contain bg-white p-6 lg:h-auto lg:max-h-[calc(100dvh-165px)] lg:w-full lg:rounded-md lg:border lg:border-[#eef0f4] lg:px-4 lg:py-6"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="product-filters-title" className="text-lg font-bold lg:text-sm lg:font-medium lg:uppercase">Filtros:</h2>
            <button
              ref={closeButton}
              type="button"
              onClick={closeFilters}
              aria-label="Cerrar filtros"
              className="grid size-10 place-items-center lg:hidden"
            >
              <X aria-hidden="true" />
            </button>
          </div>

          {hasProductFilters(filters) && (
            <button type="button" onClick={() => applyFilters(clearProductFilters(filters))} className="text-sm underline underline-offset-4">
              Limpiar filtros
            </button>
          )}
          <span role="status" className="sr-only">{isPending ? "Actualizando productos..." : ""}</span>

          <Suspense fallback={<p role="status" className="mt-3 text-sm text-slate-600">Cargando filtros de joyería...</p>}>
            <IrisFields request={irisOptions} selected={filters.iris} onToggle={toggleIrisFilter} />
          </Suspense>
        </aside>
      </div>
    </div>
  );
}
