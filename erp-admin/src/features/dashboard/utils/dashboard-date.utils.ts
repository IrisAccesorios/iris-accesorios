import type { DashboardDateRange, DashboardQuickRange } from "@/features/dashboard/types/dashboard.types";

export const BUSINESS_TIME_ZONE = "America/El_Salvador";

export function formatDashboardChartLabel(bucket: string, label: string, granularity: string, timeZone = BUSINESS_TIME_ZONE): string {
  if (granularity !== "DAY") return label;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(bucket) ? `${bucket}T12:00:00Z` : bucket);
  if (!Number.isFinite(date.getTime())) return label;
  return new Intl.DateTimeFormat("es-SV", {
    weekday: "short", day: "numeric", month: "short", timeZone,
  }).format(date);
}

function zonedToday(timeZone = BUSINESS_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

export function getDashboardDateRange(preset: Exclude<DashboardQuickRange, "CUSTOM">): DashboardDateRange {
  const endDate = zonedToday();
  const [year, month] = endDate.split("-").map(Number);
  let startDate = endDate;

  if (preset === "WEEK") {
    const weekday = new Date(`${endDate}T12:00:00Z`).getUTCDay();
    startDate = shiftDate(endDate, -(weekday === 0 ? 6 : weekday - 1));
  } else if (preset === "MONTH") {
    startDate = `${year}-${String(month).padStart(2, "0")}-01`;
  } else if (preset === "YEAR") {
    startDate = `${year}-01-01`;
  }

  return { startDate, endDate, preset };
}

export function isValidDashboardRange(startDate: string, endDate: string): boolean {
  return getDashboardRangeError(startDate, endDate) === null;
}

export const MAX_DASHBOARD_RANGE_DAYS = 366;

export function getDashboardRangeError(startDate: string, endDate: string): string | null {
  if (!startDate || !endDate) return "Selecciona la fecha inicial y la fecha final.";
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) ||
      new Date(start).toISOString().slice(0, 10) !== startDate ||
      new Date(end).toISOString().slice(0, 10) !== endDate) {
    return "Ingresa fechas válidas.";
  }
  if (end < start) return "La fecha final debe ser igual o posterior a la fecha inicial.";
  if (startDate > zonedToday() || endDate > zonedToday()) return "No puedes seleccionar fechas futuras.";
  if ((end - start) / 86_400_000 > MAX_DASHBOARD_RANGE_DAYS) {
    return "El rango máximo permitido es de 366 días entre la fecha inicial y la final. Acorta el período para continuar.";
  }
  return null;
}

export function getDashboardToday(): string { return zonedToday(); }

export function formatDashboardPeriod(range: DashboardDateRange): string {
  const format = (value: string) => new Intl.DateTimeFormat("es-SV", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
  return range.startDate === range.endDate ? format(range.startDate) : `${format(range.startDate)} – ${format(range.endDate)}`;
}
