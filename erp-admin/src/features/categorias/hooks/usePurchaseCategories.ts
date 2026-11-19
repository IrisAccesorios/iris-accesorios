"use client";

import { useCallback, useEffect, useState } from "react";

import {
  getPurchaseCategories,
  type PurchaseCategory,
} from "@/features/categorias/services/categories.service";

export interface UsePurchaseCategoriesResult {
  categories: readonly PurchaseCategory[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function usePurchaseCategories(): UsePurchaseCategoriesResult {
  const [categories, setCategories] = useState<PurchaseCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCategories = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const result = await getPurchaseCategories(signal);
      setCategories(result);
      setError(null);
    } catch (requestError: unknown) {
      if (requestError instanceof Error && requestError.name === "AbortError") {
        return;
      }

      setCategories([]);
      setError(
        requestError instanceof Error
          ? requestError.message
          : "No se pudieron cargar las categorías.",
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadCategories(controller.signal);

    return () => controller.abort();
  }, [loadCategories]);

  const refresh = useCallback(async () => {
    await loadCategories();
  }, [loadCategories]);

  return { categories, loading, error, refresh };
}
