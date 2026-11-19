"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getDashboardOverview } from "@/features/dashboard/services/dashboard.service";
import type { DashboardDateRange, DashboardKpiStates, DashboardOverview } from "@/features/dashboard/types/dashboard.types";
import { getDashboardDateRange } from "@/features/dashboard/utils/dashboard-date.utils";

export function useDashboard() {
  const [range, setRange] = useState<DashboardDateRange>(() => getDashboardDateRange("MONTH"));
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async (selectedRange: DashboardDateRange) => {
    controller.current?.abort();
    const currentController = new AbortController();
    controller.current = currentController;
    const currentRequest = ++requestId.current;
    setLoading(true);
    setOverview(null);
    setError("");
    try {
      const result = await getDashboardOverview(selectedRange, currentController.signal);
      if (!currentController.signal.aborted && currentRequest === requestId.current) setOverview(result);
    } catch (reason) {
      if (!currentController.signal.aborted && currentRequest === requestId.current) setError(reason instanceof Error ? reason.message : "No se pudo cargar el Dashboard.");
    } finally {
      if (!currentController.signal.aborted && currentRequest === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(range); return () => controller.current?.abort(); }, [load, range]);
  const summary = overview?.summary;
  const kpis: DashboardKpiStates = {
    revenue: { data: summary?.revenue ?? null, error, loading },
    sales: { data: summary?.sales ?? null, error, loading },
    "gross-margin": { data: summary?.grossMargin ?? null, error, loading },
  };

  return { range, setRange, overview, kpis, error, updating: loading, retry: () => load(range) };
}
