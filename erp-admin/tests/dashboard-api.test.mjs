import assert from "node:assert/strict";
import { test } from "node:test";
import { getDashboardOverview, normalizeDashboardOverview } from "../src/features/dashboard/services/dashboard.service.ts";

const range = { preset: "MONTH", startDate: "2026-10-01", endDate: "2026-10-26" };
const metric = (value) => ({ currentValue: value, previousValue: 20, changePercentage: 50, trend: "UP", isAvailable: true });
const payload = () => ({
  asOf: "2026-10-26T18:00:00Z",
  period: { startDate: "2026-10-01T06:00:00Z", endDate: "2026-10-27T06:00:00Z", timezone: "America/El_Salvador", granularity: "DAY" },
  comparison: { shortLabel: "vs. mes ant. (equiv.)" },
  summary: { totalRevenue: metric("120.50"), totalSalesCount: metric(3), grossProfit: { currentValue: null, previousValue: null, isAvailable: false, reason: "HISTORICAL_COST_SNAPSHOT_UNAVAILABLE" } },
  salesOverTime: [{ bucket: "26 oct", startDate: "2026-10-26T06:00:00Z", revenue: 120.5, salesCount: 3 }],
  inventory: { snapshotAsOf: "2026-10-26T18:00:00Z", items: [{ productId: "p1", name: "Champú", available: 5, status: "CRITICAL" }], pagination: { total: 1, page: 1, pageSize: 20, totalPages: 1 } },
  topProducts: [{ productId: "p1", productName: "Champú", unitsSold: 3, revenueGenerated: 120.5 }],
  customerRetention: { oneTimeBuyers: 1, recurrentBuyers: 2, repeatCustomerRate: 66.67 },
  salesChannels: { online: { revenue: 70, salesCount: 1, percentageOfTotal: 58 }, pos: { revenue: 40, salesCount: 1, percentageOfTotal: 33 }, unknown: { revenue: 10.5, salesCount: 1, percentageOfTotal: 9 } },
  dataQuality: { unknownChannelOrdersCount: 1, guestOrdersCount: 1 },
});

test("adapta el contrato real del overview sin perder métricas ni convertir valores no disponibles en cero", () => {
  const data = normalizeDashboardOverview(payload(), range);
  assert.equal(data.summary.revenue.value, 120.5);
  assert.equal(data.summary.sales.value, 3);
  assert.equal(data.summary.grossMargin.value, null);
  assert.equal(data.summary.revenue.comparisonLabel, "vs. mes ant. (equiv.)");
  assert.equal(data.salesOverTime.points[0].value, 120.5);
  assert.equal(data.salesOverTime.granularity, "DAY");
  assert.equal(data.topProducts[0].name, "Champú");
  assert.equal(data.topProducts[0].netSales, 120.5);
  assert.equal(data.inventory.items[0].available, 5);
  assert.equal(data.customerRetention.repeatCustomers, 2);
  assert.equal(data.customerRetention.repeatRate, 66.67);
  assert.equal(data.salesChannels.find((channel) => channel.channel === "UNKNOWN").share, 9);
  assert.equal(data.period.asOf, "2026-10-26T18:00:00Z");
});

test("consulta el proxy autenticado con fechas solo para CUSTOM y propaga errores del backend", async (context) => {
  const urls = [];
  context.mock.method(globalThis, "fetch", async (url) => {
    urls.push(String(url));
    return Response.json({ data: payload() });
  });
  await getDashboardOverview(range);
  await getDashboardOverview({ ...range, preset: "CUSTOM" });
  assert.equal(urls[0], "/api/dashboard/overview?period=MONTH&granularity=WEEK");
  assert.match(urls[1], /period=CUSTOM&granularity=WEEK&startDate=2026-10-01&endDate=2026-10-26/);
  context.mock.method(globalThis, "fetch", async () => Response.json({ message: "Sin permiso dashboard:read" }, { status: 403 }));
  await assert.rejects(getDashboardOverview(range), /Sin permiso dashboard:read/);
});

test("solicita la agrupación correspondiente a cada filtro de fechas", async (context) => {
  const urls = [];
  context.mock.method(globalThis, "fetch", async (url) => {
    urls.push(new URL(String(url), "http://localhost"));
    return Response.json({ data: payload() });
  });
  for (const preset of ["TODAY", "WEEK", "MONTH", "YEAR"]) {
    await getDashboardOverview({ ...range, preset });
  }
  assert.deepEqual(urls.map((url) => url.searchParams.get("granularity")), ["HOUR", "DAY", "WEEK", "MONTH"]);
});

test("conserva ingresos actuales aunque no exista período histórico para comparar", () => {
  const source = payload();
  source.summary.totalRevenue = { currentValue: 30, previousValue: null, isAvailable: false, reason: "INSUFFICIENT_HISTORICAL_DATA", trend: "N_A" };
  const data = normalizeDashboardOverview(source, range);
  assert.equal(data.summary.revenue.value, 30);
  assert.equal(data.summary.revenue.variationPercentage, null);
  assert.equal(data.topProducts[0].demand, undefined);
});

test("normaliza períodos sin ventas sin crear datos simulados", () => {
  const source = payload();
  source.summary.totalRevenue = metric(0);
  source.summary.totalSalesCount = metric(0);
  source.salesOverTime = [];
  source.topProducts = [];
  source.inventory.items = [];
  source.customerRetention = { oneTimeBuyers: 0, recurrentBuyers: 0, repeatCustomerRate: null };
  const data = normalizeDashboardOverview(source, range);
  assert.equal(data.summary.revenue.value, 0);
  assert.equal(data.summary.sales.value, 0);
  assert.deepEqual(data.salesOverTime.points, []);
  assert.deepEqual(data.topProducts, []);
  assert.equal(data.customerRetention.repeatRate, 0);
});
