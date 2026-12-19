"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getProveedores } from "@/features/proveedores/services/getProveedores";
import type { Proveedor } from "@/features/proveedores/types/proveedor.types";
import { createSupplierPageRequest, isLatestSupplierRequest, mergeSupplierResults, SUPPLIER_SEARCH_DEBOUNCE_MS } from "../utils/supplier-search";

export interface UsePurchaseSuppliersResult {
  suppliers: readonly Proveedor[];
  search: string;
  setSearch: (value: string) => void;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
  retry: () => void;
}

export function usePurchaseSuppliers(): UsePurchaseSuppliersResult {
  const [suppliers, setSuppliers] = useState<Proveedor[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    const currentRequest = ++requestId.current;
    const timeout = setTimeout(() => {
      setLoading(true); setLoadingMore(false); setError(null);
      void getProveedores(createSupplierPageRequest(search, 1))
        .then((response) => {
          if (!isLatestSupplierRequest(currentRequest, requestId.current)) return;
          setSuppliers(response.data); setPage(response.pagination.page); setTotalPages(response.pagination.totalPages);
        })
        .catch((requestError: unknown) => {
          if (!isLatestSupplierRequest(currentRequest, requestId.current)) return;
          setSuppliers([]); setPage(0); setTotalPages(0); setError(requestError instanceof Error ? requestError.message : "No se pudieron cargar los proveedores.");
        })
        .finally(() => { if (isLatestSupplierRequest(currentRequest, requestId.current)) setLoading(false); });
    }, SUPPLIER_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [retryToken, search]);

  const loadMore = useCallback(() => {
    if (loading || loadingMore || page < 1 || page >= totalPages) return;
    const currentRequest = ++requestId.current;
    setLoadingMore(true); setError(null);
    void getProveedores(createSupplierPageRequest(search, page + 1))
      .then((response) => {
        if (!isLatestSupplierRequest(currentRequest, requestId.current)) return;
        setSuppliers((current) => mergeSupplierResults(current, response.data)); setPage(response.pagination.page); setTotalPages(response.pagination.totalPages);
      })
      .catch((requestError: unknown) => { if (isLatestSupplierRequest(currentRequest, requestId.current)) setError(requestError instanceof Error ? requestError.message : "No se pudieron cargar más proveedores."); })
      .finally(() => { if (isLatestSupplierRequest(currentRequest, requestId.current)) setLoadingMore(false); });
  }, [loading, loadingMore, page, search, totalPages]);

  return { suppliers, search, setSearch, loading, loadingMore, error, hasMore: page > 0 && page < totalPages, loadMore, retry: () => setRetryToken((value) => value + 1) };
}
