export type DashboardQuickRange = "TODAY" | "WEEK" | "MONTH" | "YEAR" | "CUSTOM";

export interface DashboardDateRange { startDate: string; endDate: string; preset: DashboardQuickRange }
export type DashboardKpiKey = "revenue" | "sales" | "gross-margin";
export type DashboardTrend = "UP" | "DOWN" | "FLAT" | "N_A";
export interface DashboardPeriod { period: DashboardQuickRange; localStartDate: string; localEndDate: string; timezone: string; asOf: string }
export interface DashboardKpi { key: DashboardKpiKey; value: number | null; comparisonLabel?: string; previousValue: number | null; variationPercentage: number | null; trend: DashboardTrend; startDate: string; endDate: string; period: DashboardQuickRange; reason?: string }
export interface DashboardSummary { revenue: DashboardKpi; sales: DashboardKpi; grossMargin: DashboardKpi }
export interface DashboardTimeSeriesPoint { bucket: string; label: string; value: number }
export interface DashboardSalesOverTime { granularity: string; points: DashboardTimeSeriesPoint[] }
export type DashboardInventoryStatus = "CRITICAL" | "WARNING" | "HEALTHY";
export interface DashboardInventoryItem { rowKey: string; productId: string; name: string; available: number; status: DashboardInventoryStatus }
export interface DashboardPagination { total: number; page: number; pageSize: number; totalPages: number }
export interface DashboardInventory { snapshotAsOf: string; items: DashboardInventoryItem[]; pagination: DashboardPagination }
export type DashboardDemand = "HIGH" | "MEDIUM" | "LOW";
export interface DashboardRankingItem { productId: string; sku: string; name: string; unitsSold: number; netSales: number; demand?: DashboardDemand }
export interface DashboardCustomerRetention { uniquePurchaseCustomers: number; repeatCustomers: number; repeatRate: number; anonymousSales: number }
export type DashboardSalesChannel = "PHYSICAL" | "ONLINE" | "UNKNOWN";
export interface DashboardChannel { channel: DashboardSalesChannel; revenue: number; salesCount: number; share: number }
export interface DashboardDataQuality { unknownChannelSales: number; unidentifiedCustomerSales: number; historicalCostCoverageRatio: number | null }
export interface DashboardOverview { period: DashboardPeriod; summary: DashboardSummary; salesOverTime: DashboardSalesOverTime; inventory: DashboardInventory; topProducts: DashboardRankingItem[]; customerRetention: DashboardCustomerRetention; salesChannels: DashboardChannel[]; dataQuality: DashboardDataQuality }
export interface DashboardSectionState<T> { data: T | null; error: string; loading: boolean }
export type DashboardKpiStates = Record<DashboardKpiKey, DashboardSectionState<DashboardKpi>>;
