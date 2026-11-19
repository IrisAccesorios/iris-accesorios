"use client";

import { ArrowDownRight, ArrowRight, ArrowUpRight, CircleDollarSign, Percent, ShoppingCart } from "lucide-react";
import type { DashboardKpi, DashboardKpiKey, DashboardQuickRange, DashboardSectionState } from "@/features/dashboard/types/dashboard.types";
import { dashboardInteger, dashboardMoney, dashboardPercentage } from "@/features/dashboard/utils/dashboard-format.utils";

const periodLabels: Record<DashboardQuickRange, string> = { TODAY: "HOY", WEEK: "SEMANA", MONTH: "MES", YEAR: "AÑO", CUSTOM: "PERSONALIZADO" };
const comparisonLabels: Record<DashboardQuickRange, string> = { TODAY: "vs día anterior", WEEK: "vs semana anterior", MONTH: "vs mes anterior", YEAR: "vs año anterior", CUSTOM: "vs periodo anterior" };
const config = {
  revenue: { title: "INGRESOS TOTALES", icon: CircleDollarSign, iconClass: "bg-[#eaf0ff] text-[#075ee8]" },
  sales: { title: "VENTAS TOTALES", icon: ShoppingCart, iconClass: "bg-[#f1eaff] text-[#8c4cff]" },
  "gross-margin": { title: "RENTABILIDAD BRUTA %", icon: Percent, iconClass: "bg-[#fff4e3] text-[#f38b00]" },
} satisfies Record<DashboardKpiKey, { title: string; icon: typeof CircleDollarSign; iconClass: string }>;

export function DashboardKpiCard({ type, state, onRetry }: { type: DashboardKpiKey; state: DashboardSectionState<DashboardKpi>; onRetry: () => void }) {
  const item = config[type];
  if (state.loading && !state.data) return <article className="h-[126px] animate-pulse rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><div className="h-full rounded-lg bg-slate-100" /></article>;
  if (state.error && !state.data) return <article className="min-h-[126px] rounded-xl border border-red-200 bg-white p-5 shadow-sm"><p className="text-sm font-bold text-slate-800">{item.title}</p><div className="mt-3 flex items-center justify-between gap-3"><p className="text-xs text-red-600">No se pudo cargar.</p><button onClick={onRetry} className="text-xs font-bold text-blue-700 underline">Reintentar</button></div></article>;

  const data = state.data!;
  const Icon = item.icon;
  const value = data.value == null ? "No disponible" : type === "sales" ? dashboardInteger.format(data.value) : type === "gross-margin" ? `${dashboardPercentage.format(data.value)}%` : dashboardMoney.format(data.value);
  const TrendIcon = data.trend === "UP" ? ArrowUpRight : data.trend === "DOWN" ? ArrowDownRight : ArrowRight;
  const trendClass = data.trend === "UP" ? "text-emerald-600" : data.trend === "DOWN" ? "text-red-600" : "text-slate-500";

  return <article className="relative flex min-h-[126px] items-center gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
    {state.loading && <span className="absolute right-3 top-3 size-3 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" aria-label="Actualizando" />}
    <span className={`grid size-14 shrink-0 place-items-center rounded-full ${item.iconClass}`}><Icon size={28} strokeWidth={2} /></span>
    <div className="min-w-0">
      <span className="inline-flex rounded bg-[#eef4ff] px-2 py-0.5 text-[10px] font-bold leading-none text-[#075ee8]">{periodLabels[data.period]}</span>
      <h2 className="mt-1 truncate text-[12px] font-bold leading-tight text-[#284565]">{item.title}</h2>
      <p className="mt-0.5 whitespace-nowrap text-[25px] font-bold leading-none tracking-tight text-[#071126]">{value}</p>
      {data.value == null ? <p className="mt-2 text-xs text-slate-500">{data.reason === "HISTORICAL_COST_SNAPSHOT_UNAVAILABLE" ? "Faltan costos históricos para calcularlo." : "Sin datos para calcular este indicador."}</p> : <div className={`mt-1 flex items-center gap-1 text-[11px] font-semibold ${trendClass}`}><span>{data.comparisonLabel ?? comparisonLabels[data.period]}</span><TrendIcon size={13} strokeWidth={2.5} />{data.variationPercentage == null ? <span>Sin comparación</span> : <span>{dashboardPercentage.format(Math.abs(data.variationPercentage))}%</span>}</div>}
      {state.error && <button onClick={onRetry} className="mt-1 text-[10px] font-bold text-red-600 underline">Error al actualizar · Reintentar</button>}
    </div>
  </article>;
}
