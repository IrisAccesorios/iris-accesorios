import type { DashboardChannel, DashboardDateRange, DashboardInventory, DashboardKpi, DashboardKpiKey, DashboardOverview, DashboardRankingItem, DashboardTrend } from "@/features/dashboard/types/dashboard.types";

type JsonObject = Record<string, unknown>;
const asObject = (value: unknown): JsonObject => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("La respuesta del Dashboard no es válida.");
  return value as JsonObject;
};
const asNumber = (value: unknown, fallback = 0): number => {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed)) throw new Error("El Dashboard recibió un valor numérico inválido.");
  return parsed;
};

function normalizeTrend(value: unknown, variation: number | null): DashboardTrend {
  const normalized = String(value ?? "").toUpperCase();
  if (["UP", "DOWN", "FLAT", "N_A"].includes(normalized)) return normalized as DashboardTrend;
  if (variation == null) return "N_A";
  return variation > 0 ? "UP" : variation < 0 ? "DOWN" : "FLAT";
}

function normalizeKpi(value: unknown, key: DashboardKpiKey, range: DashboardDateRange): DashboardKpi {
  const source = asObject(value);
  const rawVariation = source.changePercentage ?? source.variationPercentage;
  const variation = rawVariation == null ? null : asNumber(rawVariation);
  const rawValue = "currentValue" in source ? source.currentValue : source.value;
  // isAvailable describe la comparación histórica, no el valor actual.
  const available = rawValue != null;
  return { key, value: available ? asNumber(rawValue) : null, previousValue: source.previousValue == null ? null : asNumber(source.previousValue), variationPercentage: variation, trend: normalizeTrend(source.trend, variation), startDate: String(source.startDate ?? range.startDate), endDate: String(source.endDate ?? range.endDate), period: range.preset, reason: source.reason == null ? undefined : String(source.reason) };
}

function buildParams(range: DashboardDateRange): URLSearchParams {
  const spanDays = (Date.parse(range.endDate) - Date.parse(range.startDate)) / 86_400_000;
  const granularity = range.preset === "TODAY" ? "HOUR"
    : range.preset === "WEEK" ? "DAY"
    : range.preset === "MONTH" ? "WEEK"
    : range.preset === "YEAR" ? "MONTH"
    : spanDays <= 7 ? "DAY" : spanDays <= 31 ? "WEEK" : "MONTH";
  const params = new URLSearchParams({ period: range.preset, granularity });
  if (range.preset === "CUSTOM") { params.set("startDate", range.startDate); params.set("endDate", range.endDate); }
  return params;
}

async function request(path: string, range: DashboardDateRange, signal?: AbortSignal): Promise<JsonObject> {
  const response = await fetch(`/api/dashboard/${path}?${buildParams(range)}`, { cache: "no-store", signal });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = body && typeof body === "object" ? body as JsonObject : {};
    throw new Error(String(error.message ?? "No se pudo consultar el Dashboard."));
  }
  const root = asObject(body);
  return root.data && typeof root.data === "object" ? asObject(root.data) : root;
}

export function normalizeDashboardOverview(source: JsonObject, range: DashboardDateRange): DashboardOverview {
  const period = asObject(source.period);
  const summary = asObject(source.summary);
  const series = Array.isArray(source.salesOverTime) ? { points: source.salesOverTime, granularity: period.granularity } : asObject(source.salesOverTime);
  const inventory = asObject(source.inventory);
  const pagination = asObject(inventory.pagination);
  const inventoryRowOccurrences = new Map<string, number>();
  const inventoryItems: DashboardInventory["items"] = (Array.isArray(inventory.items) ? inventory.items : []).map((item) => {
    const row = asObject(item);
    const productId = String(row.productId);
    const identity = JSON.stringify([productId, row.sku ?? null, row.branchId ?? null]);
    // El overview no expone el ID del detalle de inventario.
    const occurrence = (inventoryRowOccurrences.get(identity) ?? 0) + 1;
    inventoryRowOccurrences.set(identity, occurrence);
    return {
      rowKey: `${identity}:${occurrence}`,
      productId,
      name: String(row.name),
      available: asNumber(row.available ?? row.qty),
      status: String(row.status) as DashboardInventory["items"][number]["status"],
    };
  });
  const retention = asObject(source.customerRetention);
  const quality = asObject(source.dataQuality);
  const comparison = source.comparison ? asObject(source.comparison) : {};
  const channelSource = Array.isArray(source.salesChannels) ? source.salesChannels : Object.entries(asObject(source.salesChannels)).map(([key, value]) => ({ ...asObject(value), channel: key === "pos" ? "PHYSICAL" : key.toUpperCase() }));
  const products = Array.isArray(source.topProducts) ? source.topProducts : [];
  const anonymous = retention.anonymousSales && typeof retention.anonymousSales === "object" ? asObject(retention.anonymousSales).orderCount : retention.anonymousSales;
  return {
    period: { period: range.preset, localStartDate: String(period.localStartDate ?? range.startDate), localEndDate: String(period.localEndDate ?? range.endDate), timezone: String(period.timezone ?? "America/El_Salvador"), asOf: String(source.asOf ?? period.asOf ?? new Date().toISOString()) },
    summary: { revenue: { ...normalizeKpi(summary.totalRevenue ?? summary.revenue, "revenue", range), comparisonLabel: comparison.shortLabel == null ? undefined : String(comparison.shortLabel) }, sales: { ...normalizeKpi(summary.totalSalesCount ?? summary.sales, "sales", range), comparisonLabel: comparison.shortLabel == null ? undefined : String(comparison.shortLabel) }, grossMargin: { ...normalizeKpi(summary.grossProfit ?? summary.grossMargin, "gross-margin", range), comparisonLabel: comparison.shortLabel == null ? undefined : String(comparison.shortLabel) } },
    salesOverTime: { granularity: String(series.granularity ?? "WEEK"), points: (Array.isArray(series.points) ? series.points : []).map((item) => { const point = asObject(item); return { bucket: String(point.startDate ?? point.bucket), label: String(point.label ?? point.bucket), value: asNumber(point.revenue ?? point.value) }; }) },
    inventory: { snapshotAsOf: String(inventory.snapshotAsOf ?? new Date().toISOString()), items: inventoryItems, pagination: { total: asNumber(pagination.total), page: asNumber(pagination.page, 1), pageSize: asNumber(pagination.pageSize, 10), totalPages: asNumber(pagination.totalPages, 1) } },
    topProducts: products.map((item) => { const row = asObject(item); return { productId: String(row.productId), sku: String(row.sku ?? ""), name: String(row.productName ?? row.name), unitsSold: asNumber(row.unitsSold ?? row.netQuantity), netSales: asNumber(row.revenueGenerated ?? row.netSales), demand: row.demand == null ? undefined : String(row.demand) as DashboardRankingItem["demand"] }; }),
    customerRetention: { uniquePurchaseCustomers: asNumber(retention.oneTimeBuyers ?? retention.uniquePurchaseCustomers), repeatCustomers: asNumber(retention.recurrentBuyers ?? retention.repeatCustomers), repeatRate: asNumber(retention.repeatCustomerRate ?? retention.repeatRate), anonymousSales: asNumber(anonymous ?? quality.guestOrdersCount) },
    salesChannels: channelSource.map((item) => { const row = asObject(item); return { channel: String(row.channel) as DashboardChannel["channel"], revenue: asNumber(row.revenue), salesCount: asNumber(row.salesCount), share: asNumber(row.percentageOfTotal ?? row.share) }; }),
    dataQuality: { unknownChannelSales: asNumber(quality.unknownChannelOrdersCount ?? quality.unknownChannelSales), unidentifiedCustomerSales: asNumber(quality.guestOrdersCount ?? quality.unidentifiedCustomerSales), historicalCostCoverageRatio: quality.historicalCostCoverageRatio == null ? null : asNumber(quality.historicalCostCoverageRatio) },
  };
}

export async function getDashboardOverview(range: DashboardDateRange, signal?: AbortSignal): Promise<DashboardOverview> {
  return normalizeDashboardOverview(await request("overview", range, signal), range);
}
