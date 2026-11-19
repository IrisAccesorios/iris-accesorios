import { http, HttpResponse } from "msw";

const API = process.env.BACKEND_API_URL?.replace(/\/+$/, "") ?? "http://localhost:3000/api/v1";
const json = (body: unknown) => new HttpResponse<string>(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
const period = (request: Request) => { const url = new URL(request.url); return { period: url.searchParams.get("period") ?? "MONTH", localStartDate: url.searchParams.get("startDate") ?? "2026-10-01", localEndDate: url.searchParams.get("endDate") ?? "2026-10-10", timezone: "America/El_Salvador", asOf: "2026-10-10T16:00:00.000Z" }; };
const summary = {
  revenue: { value: "112400.00", previousValue: "94772.34", changePercentage: 18.6, trend: "UP" },
  sales: { value: 1245, previousValue: 1138, changePercentage: 9.4, trend: "UP" },
  grossMargin: { value: "34.7", previousValue: "35.45", changePercentage: -2.1, trend: "DOWN" },
};
const salesOverTime = { granularity: "WEEK", points: [52, 74, 86, 113].map((value, index) => ({ bucket: `2026-W${index + 1}`, label: `Sem ${index + 1}`, value: String(value * 1000) })) };
const inventory = { snapshotAsOf: "2026-10-10T16:00:00.000Z", items: [["Producto A", 120, "HEALTHY"], ["Producto B", 50, "HEALTHY"], ["Producto C", 23, "WARNING"], ["Producto D", 8, "CRITICAL"], ["Producto E", 5, "CRITICAL"]].map(([name, available, status], index) => ({ productId: `product-${index + 1}`, name, available, status })), pagination: { total: 5, page: 1, pageSize: 10, totalPages: 1 } };
const topProducts = [560, 450, 390, 320, 280, 210, 240, 210, 190, 160].map((unitsSold, index) => ({ productId: `product-${index + 1}`, sku: `SKU-${index + 1}`, name: `Producto ${String.fromCharCode(65 + index)}`, unitsSold, netSales: String(unitsSold * 12), demand: index < 2 ? "HIGH" : index < 8 ? "MEDIUM" : "LOW" }));
const customerRetention = { uniquePurchaseCustomers: 842, repeatCustomers: 273, repeatRate: 32.4, anonymousSales: 17 };
const salesChannels = [{ channel: "ONLINE", revenue: "65192.00", salesCount: 722, share: 58 }, { channel: "PHYSICAL", revenue: "47208.00", salesCount: 523, share: 42 }, { channel: "UNKNOWN", revenue: "0.00", salesCount: 0, share: 0 }];
const dataQuality = { unknownChannelSales: 0, unidentifiedCustomerSales: 17, historicalCostCoverageRatio: null };

export const dashboardHandlers = [
  http.get(`${API}/dashboard/overview`, ({ request }) => json({ data: { period: period(request), summary, salesOverTime, inventory, topProducts, customerRetention, salesChannels, dataQuality } })),
  http.get(`${API}/dashboard/summary`, ({ request }) => json({ data: { period: period(request), ...summary } })),
  http.get(`${API}/dashboard/sales-over-time`, () => json({ data: salesOverTime })),
  http.get(`${API}/dashboard/inventory`, () => json({ data: inventory })),
  http.get(`${API}/dashboard/top-products`, () => json({ data: topProducts })),
  http.get(`${API}/dashboard/customer-retention`, () => json({ data: customerRetention })),
  http.get(`${API}/dashboard/sales-channels`, () => json({ data: salesChannels })),
];
