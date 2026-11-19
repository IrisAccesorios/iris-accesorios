"use client";

import { CalendarDays, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DashboardDateRange } from "@/features/dashboard/types/dashboard.types";
import { getDashboardToday, getDashboardRangeError } from "@/features/dashboard/utils/dashboard-date.utils";

interface Props { open: boolean; current: DashboardDateRange; onCancel: () => void; onApply: (range: DashboardDateRange) => void }

export function CustomDateRangeModal({ open, current, onCancel, onApply }: Props) {
  const firstInput = useRef<HTMLInputElement>(null);
  const [startDate, setStartDate] = useState(current.startDate);
  const [endDate, setEndDate] = useState(current.endDate);
  useEffect(() => {
    if (!open) return;
    setStartDate(current.startDate); setEndDate(current.endDate);
    window.setTimeout(() => firstInput.current?.focus(), 0);
  }, [current, open]);
  if (!open) return null;
  const rangeError = getDashboardRangeError(startDate, endDate);
  const valid = rangeError === null;
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-black/45 p-4" role="presentation" onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="custom-range-title" className="relative w-full max-w-lg rounded-xl bg-white p-5 shadow-2xl sm:p-7">
        <button type="button" onClick={onCancel} aria-label="Cerrar" className="absolute right-3 top-3 rounded p-2 hover:bg-brand-primary-soft"><X size={20} /></button>
        <CalendarDays className="text-brand-primary" size={30} />
        <h2 id="custom-range-title" className="mt-3 text-xl font-bold">Seleccionar periodo</h2>
        <p id="custom-range-help" className="mt-1 text-sm text-slate-600">Selecciona un período de hasta 366 días entre ambas fechas, sin incluir fechas futuras.</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold">Fecha inicial<input ref={firstInput} type="date" value={startDate} max={getDashboardToday()} onChange={(event) => setStartDate(event.target.value)} className="mt-2 h-11 w-full rounded-md border border-slate-400 px-3 font-normal" /></label>
          <label className="text-sm font-semibold">Fecha final<input type="date" value={endDate} min={startDate} max={getDashboardToday()} onChange={(event) => setEndDate(event.target.value)} className="mt-2 h-11 w-full rounded-md border border-slate-400 px-3 font-normal" /></label>
        </div>
        {rangeError && <p id="custom-range-error" role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-600">{rangeError}</p>}
        <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onCancel} className="h-11 rounded-md border border-brand-primary px-6 font-semibold text-brand-primary">Cancelar</button>
          <button type="button" disabled={!valid} aria-describedby={rangeError ? "custom-range-error" : "custom-range-help"} onClick={() => { if (getDashboardRangeError(startDate, endDate) === null) onApply({ startDate, endDate, preset: "CUSTOM" }); }} className="h-11 rounded-md bg-brand-primary px-6 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">Aplicar</button>
        </div>
      </section>
    </div>
  );
}
