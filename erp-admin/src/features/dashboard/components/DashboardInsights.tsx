"use client";

import type { DashboardInventoryStatus, DashboardOverview } from "@/features/dashboard/types/dashboard.types";
import { formatDashboardChartLabel } from "@/features/dashboard/utils/dashboard-date.utils";

const inventoryStatus: Record<DashboardInventoryStatus, { label: string; color: string }> = {
  HEALTHY: { label: "Alto", color: "bg-emerald-100 text-emerald-700" },
  WARNING: { label: "Medio", color: "bg-amber-100 text-amber-700" },
  CRITICAL: { label: "Bajo", color: "bg-red-100 text-red-700" },
};
const demandLabels = { HIGH: "Alta", MEDIUM: "Media", LOW: "Baja" } as const;

export function DashboardInsights({ data }: { data: DashboardOverview | null }) {
  if (!data) return <div className="h-96 animate-pulse rounded-xl bg-slate-100" aria-label="Cargando análisis" />;
  const points = data.salesOverTime.points.map((point) => ({ ...point, label: formatDashboardChartLabel(point.bucket, point.label, data.salesOverTime.granularity, data.period.timezone) }));
  const maxValue = Math.max(...points.map((point) => point.value), 1);
  const coordinates = points.map((point, index) => ({ ...point, x: 90 + index * (525 / Math.max(points.length - 1, 1)), y: 205 - (point.value / maxValue) * 150 }));
  const linePath = coordinates.map((point, index) => `${index ? "L" : "M"}${point.x} ${point.y}`).join(" ");
  const labelCount = Math.min(points.length, 6);
  const labelIndexes = new Set(Array.from({ length: labelCount }, (_, index) => Math.round(index * (points.length - 1) / Math.max(labelCount - 1, 1))));
  const denseSeries = points.length > 8;
  const money = (value: number) => new Intl.NumberFormat("es-SV", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value);
  const onlineShare = data.salesChannels.find((item) => item.channel === "ONLINE")?.share ?? 0;
  const physicalShare = data.salesChannels.find((item) => item.channel === "PHYSICAL")?.share ?? 0;
  const unknownShare = data.salesChannels.find((item) => item.channel === "UNKNOWN")?.share ?? 0;
  return <div className="space-y-5">
    <div className="grid min-w-0 gap-5 xl:grid-cols-[2fr_1fr]">
      <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <span className="rounded bg-[#111944] px-3 py-1 text-[10px] font-bold text-white">EVOLUCIÓN DEL NEGOCIO</span>
        <h2 className="mt-3 text-lg font-bold">Ventas en el tiempo</h2><p className="text-xs text-violet-600">¿Cómo van las ventas con el tiempo?</p>
        <div className="mt-5 w-full min-w-0"><svg viewBox="0 0 680 245" preserveAspectRatio="xMidYMid meet" className="h-auto w-full min-w-0" role="img" aria-label="Gráfico de ingresos del período seleccionado">
          {[45,85,125,165,205].map((y) => <line key={y} x1="55" x2="650" y1={y} y2={y} stroke="#e6eaf2" />)}
          {coordinates.length > 1 && <path d={`${linePath} L${coordinates.at(-1)?.x} 205 L${coordinates[0].x} 205 Z`} fill="#e8edff" />}
          <path d={linePath} fill="none" stroke="#1646ed" strokeWidth="3" />
          {coordinates.map((point, index) => {
            const showLabel = labelIndexes.has(index);
            return <g key={point.bucket}>
              {(!denseSeries || point.value > 0 || showLabel) && <circle cx={point.x} cy={point.y} r={denseSeries ? 3 : 5} fill="white" stroke="#1646ed" strokeWidth="2" />}
              {(!denseSeries || showLabel) && point.value > 0 && <text x={point.x} y={point.y - 12} textAnchor="middle" fontSize="11" fontWeight="600" fill="#1646ed">{money(point.value)}</text>}
              {showLabel && <text x={point.x} y="230" textAnchor="middle" fontSize="11" fill="#64748b">{point.label}</text>}
              <circle cx={point.x} cy={point.y} r="10" fill="transparent" tabIndex={0} aria-label={`${point.label}: ${money(point.value)}`} className="cursor-pointer focus:outline-none focus:stroke-brand-primary">
                <title>{point.label}: {money(point.value)}</title>
              </circle>
            </g>;
          })}
          {points.length > 0 && points.every((point) => point.value === 0) && <text x="352" y="120" textAnchor="middle" fontSize="13" fill="#64748b">Sin ingresos en este período</text>}
        </svg></div>
      </section>
      <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <span className="rounded bg-emerald-500 px-3 py-1 text-[10px] font-bold text-white">OPERATIVO</span><h2 className="mt-3 text-lg font-bold">Estado del inventario y alertas</h2><p className="text-xs text-violet-600">¿Qué productos se están acabando?</p>
        <div className="mt-5 min-w-0"><div className="grid grid-cols-[minmax(0,1fr)_54px_64px] gap-2 border-b pb-2 text-[9px] font-semibold text-slate-500 sm:grid-cols-[minmax(0,1fr)_70px_84px] sm:text-[10px]"><span>PRODUCTO</span><span className="text-center">STOCK</span><span className="text-center">ESTADO</span></div>{data.inventory.items.map((item) => { const status = inventoryStatus[item.status]; return <div key={item.rowKey} className="grid min-w-0 grid-cols-[minmax(0,1fr)_54px_64px] items-center gap-2 border-b py-3 text-xs sm:grid-cols-[minmax(0,1fr)_70px_84px] sm:text-sm"><strong className="min-w-0 truncate">{item.name}</strong><span className="text-center font-medium">{item.available}</span><span className={`rounded-full px-1.5 py-1 text-center text-[10px] font-semibold sm:text-xs ${status.color}`}>{status.label}</span></div>; })}</div>
      </section>
    </div>
    <div className="grid gap-5 xl:grid-cols-[1.45fr_.85fr_.85fr]">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-lg font-bold">Productos más vendidos</h2><p className="text-xs text-violet-600">¿Qué productos se están vendiendo más?</p><div className="mt-5"><div className="grid grid-cols-[1fr_90px_90px] border-b pb-2 text-[10px] font-semibold text-slate-500"><span>PRODUCTO</span><span>UNIDADES</span><span>DEMANDA</span></div>{data.topProducts.map((item) => { const demand = item.demand ? demandLabels[item.demand] : "—"; return <div key={item.productId} className="grid grid-cols-[1fr_90px_90px] items-center border-b py-2 text-sm"><span>{item.name}</span><span>{item.unitsSold}</span><span className={`w-16 rounded-full px-2 py-1 text-center text-xs font-semibold ${demand === "Alta" ? "bg-emerald-100 text-emerald-700" : demand === "Media" ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>{demand}</span></div>; })}</div></section>
      <section className="rounded-xl border border-slate-200 bg-white p-5 text-center shadow-sm"><div className="text-left"><span className="rounded bg-violet-500 px-3 py-1 text-[10px] font-bold text-white">FIDELIZACIÓN</span><h2 className="mt-3 text-lg font-bold">¿Los clientes vuelven a comprar?</h2><p className="mt-2 text-xs text-slate-500">Clientes identificados según su historial de compras.</p></div><div className="relative mx-auto mt-8 size-44 rounded-full" style={{background:`conic-gradient(#10b981 0 ${data.customerRetention.repeatRate}%, #cbd5e1 ${data.customerRetention.repeatRate}% 100%)`}}><div className="absolute inset-6 grid place-items-center rounded-full bg-white"><div><strong className="text-3xl text-emerald-500">{data.customerRetention.repeatRate}%</strong><p className="text-xs text-slate-500">Retorno</p></div></div></div><div className="mt-8 grid grid-cols-2 gap-3"><div className="rounded-lg bg-slate-50 p-4"><strong className="text-2xl">{data.customerRetention.repeatCustomers}</strong><p className="text-xs text-slate-500">Clientes que regresaron</p></div><div className="rounded-lg bg-slate-50 p-4"><strong className="text-2xl">{data.customerRetention.uniquePurchaseCustomers}</strong><p className="text-xs text-slate-500">Compra única</p></div></div></section>
      <section className="rounded-xl border border-slate-200 bg-white p-5 text-center shadow-sm"><div className="text-left"><span className="rounded bg-slate-600 px-3 py-1 text-[10px] font-bold text-white">CANALES DE VENTA</span><h2 className="mt-3 text-lg font-bold">Tienda en Línea vs Tienda Física</h2><p className="text-xs text-violet-600">¿Por dónde nos compran más?</p></div><div className="relative mx-auto mt-12 size-48 rounded-full" style={{background:`conic-gradient(#2563eb 0 ${onlineShare}%, #10b981 ${onlineShare}% ${onlineShare + physicalShare}%, #94a3b8 ${onlineShare + physicalShare}% 100%)`}}><div className="absolute inset-7 grid place-items-center rounded-full bg-white"><div><strong className="text-3xl text-blue-600">{onlineShare}%</strong><p className="text-xs text-slate-500">Tienda en línea</p></div></div></div><div className="mt-8 flex flex-wrap justify-center gap-4 text-xs"><span className="before:mr-1 before:inline-block before:size-2 before:bg-blue-600">En línea</span><span className="before:mr-1 before:inline-block before:size-2 before:bg-emerald-500">Física</span>{unknownShare > 0 && <span className="before:mr-1 before:inline-block before:size-2 before:bg-slate-400">Sin clasificar ({unknownShare}%)</span>}</div></section>
    </div>
  </div>;
}
