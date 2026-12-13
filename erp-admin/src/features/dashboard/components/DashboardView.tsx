"use client";

import { RefreshCw } from "lucide-react";
import { useDashboard } from "@/features/dashboard/hooks/useDashboard";
import { DashboardDateFilters } from "./DashboardDateFilters";
import { DashboardKpiCard } from "./DashboardKpiCard";
import { DashboardInsights } from "./DashboardInsights";

export function DashboardView() {
  const dashboard = useDashboard();
  return <div className="mx-auto w-full max-w-7xl space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <h1 className="sr-only">Dashboard</h1>
      <p className="erp-page-description mt-0!">Monitorea los indicadores del negocio y del comercio electrónico.</p>
      {dashboard.updating && (
        <span className="inline-flex items-center gap-2 text-sm text-brand-primary">
          <RefreshCw className="size-4 animate-spin" />Actualizando información
        </span>
      )}
    </header>
    <DashboardDateFilters value={dashboard.range} onChange={dashboard.setRange} />
    {dashboard.error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{dashboard.error}</p>}
    <div className="rounded-xl bg-[#f4f6fa] p-3 sm:p-6"><section aria-label="Indicadores principales"><div className="grid gap-5 md:grid-cols-3"><DashboardKpiCard type="revenue" state={dashboard.kpis.revenue} onRetry={() => void dashboard.retry()} /><DashboardKpiCard type="sales" state={dashboard.kpis.sales} onRetry={() => void dashboard.retry()} /><DashboardKpiCard type="gross-margin" state={dashboard.kpis["gross-margin"]} onRetry={() => void dashboard.retry()} /></div></section>{!dashboard.error && <div className="mt-6"><DashboardInsights data={dashboard.overview} /></div>}</div>
  </div>;
}
