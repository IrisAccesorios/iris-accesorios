"use client";

import { useState } from "react";
import type { DashboardDateRange, DashboardQuickRange } from "@/features/dashboard/types/dashboard.types";
import { formatDashboardPeriod, getDashboardDateRange } from "@/features/dashboard/utils/dashboard-date.utils";
import { CustomDateRangeModal } from "./CustomDateRangeModal";

const options: Array<{ key: DashboardQuickRange; label: string }> = [
  { key: "TODAY", label: "Hoy" }, { key: "WEEK", label: "Semana" }, { key: "MONTH", label: "Mes" }, { key: "YEAR", label: "Año" }, { key: "CUSTOM", label: "Personalizado" },
];

export function DashboardDateFilters({ value, onChange }: { value: DashboardDateRange; onChange: (range: DashboardDateRange) => void }) {
  const [customOpen, setCustomOpen] = useState(false);
  const select = (key: DashboardQuickRange) => key === "CUSTOM" ? setCustomOpen(true) : onChange(getDashboardDateRange(key));
  return <>
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Rango de fechas">
          {options.map((option) => <button key={option.key} type="button" aria-pressed={value.preset === option.key} onClick={() => select(option.key)} className={`min-h-10 rounded-md border px-4 text-sm font-semibold transition ${value.preset === option.key ? "border-brand-primary bg-brand-primary text-white" : "border-slate-300 bg-white text-slate-700 hover:border-brand-primary hover:text-brand-primary"}`}>{option.label}</button>)}
        </div>
        <div className="lg:text-right"><p className="text-xs text-slate-500">Periodo analizado:</p><p className="mt-1 font-semibold text-slate-900">{formatDashboardPeriod(value)}</p></div>
      </div>
    </div>
    <CustomDateRangeModal open={customOpen} current={value} onCancel={() => setCustomOpen(false)} onApply={(range) => { onChange(range); setCustomOpen(false); }} />
  </>;
}
