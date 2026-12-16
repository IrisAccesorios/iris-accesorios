"use client";

import { Check, ChevronDown, LoaderCircle, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Proveedor } from "@/features/proveedores/types/proveedor.types";

type SupplierComboboxProps = {
  suppliers: readonly Proveedor[];
  search: string;
  onSearchChange: (value: string) => void;
  selectedId: string;
  selectedLabel?: string;
  onSelect: (supplierId: string) => void;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error: string | null;
  onLoadMore: () => void;
  onRetry: () => void;
  invalid?: boolean;
};

export function SupplierCombobox({ suppliers, search, onSearchChange, selectedId, selectedLabel, onSelect, loading, loadingMore, hasMore, error, onLoadMore, onRetry, invalid }: SupplierComboboxProps) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const selected = suppliers.find((supplier) => supplier.id === selectedId);
  const selectedOption = selectedId && !selected ? { id: selectedId, provider: selectedLabel ?? "Proveedor seleccionado" } : null;
  const options = selectedOption ? [selectedOption, ...suppliers.filter((supplier) => supplier.id !== selectedId)] : suppliers;
  const displayValue = open || search ? search : selected?.provider ?? selectedLabel ?? "";

  useEffect(() => { if (!open) setActiveIndex(-1); }, [open]);

  const choose = (supplier: Proveedor) => {
    onSelect(supplier.id); onSearchChange(""); setOpen(false); inputRef.current?.focus();
  };

  return <div className="relative w-full max-w-[360px]">
    <div className={`flex h-11 items-center rounded-[5px] border bg-white focus-within:border-brand-primary focus-within:ring-1 focus-within:ring-brand-primary ${invalid ? "border-red-600" : "border-[#878A92]"}`}>
      <input ref={inputRef} id="purchase-supplier" role="combobox" aria-autocomplete="list" aria-controls={listId} aria-expanded={open} aria-invalid={invalid || undefined} value={displayValue} placeholder="Buscar proveedor" onFocus={() => { setOpen(true); if (!search) onSearchChange(""); }} onChange={(event) => { onSearchChange(event.target.value); setOpen(true); setActiveIndex(-1); }} onKeyDown={(event) => {
        if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActiveIndex((value) => Math.min(value + 1, options.length - 1)); }
        if (event.key === "ArrowUp") { event.preventDefault(); setActiveIndex((value) => Math.max(value - 1, 0)); }
        if (event.key === "Enter" && open && options[activeIndex]) { event.preventDefault(); choose(options[activeIndex]); }
        if (event.key === "Escape") { setOpen(false); inputRef.current?.blur(); }
      }} className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none" />
      <button type="button" aria-label="Abrir proveedores" onClick={() => { setOpen((value) => !value); inputRef.current?.focus(); }} className="px-3 text-slate-500"><ChevronDown size={18} aria-hidden="true" /></button>
    </div>
    {open && <div id={listId} role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-slate-300 bg-white shadow-lg">
      {loading && <p role="status" className="px-3 py-3 text-sm text-slate-500"><LoaderCircle className="mr-2 inline animate-spin" size={16} />Cargando proveedores...</p>}
      {!loading && error && <div className="px-3 py-3 text-sm text-red-600"><p role="alert">No se pudieron cargar los proveedores.</p><button type="button" onClick={onRetry} className="mt-2 inline-flex items-center gap-1 font-semibold underline"><RotateCcw size={14} />Reintentar</button></div>}
      {!loading && !error && options.length === 0 && <p className="px-3 py-3 text-sm text-slate-500">No se encontraron proveedores.</p>}
      {!loading && !error && options.map((supplier, index) => <button key={supplier.id} type="button" role="option" aria-selected={supplier.id === selectedId} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(supplier)} className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${index === activeIndex ? "bg-slate-100" : "hover:bg-slate-50"}`}><span className="truncate">{supplier.provider}</span>{supplier.id === selectedId && <Check size={16} aria-label="Seleccionado" className="shrink-0 text-brand-primary" />}</button>)}
      {!loading && !error && hasMore && <button type="button" onClick={onLoadMore} disabled={loadingMore} className="flex w-full items-center justify-center gap-2 border-t px-3 py-2 text-sm font-semibold text-brand-primary disabled:opacity-60">{loadingMore && <LoaderCircle className="animate-spin" size={15} />}{loadingMore ? "Cargando..." : "Cargar más"}</button>}
    </div>}
  </div>;
}
