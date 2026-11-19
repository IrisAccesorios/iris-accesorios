"use client";

import { useCallback, useEffect, useState } from "react";

import { getPuntoVentaProducts } from "../services/punto-venta.service";
import type { PuntoVentaProduct } from "../types/punto-venta.types";

export function usePuntoVentaProducts() {
  const [products, setProducts] = useState<
    readonly PuntoVentaProduct[]
  >([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await getPuntoVentaProducts();

      setProducts(response);
    } catch {
      setProducts([]);
      setError(
        "No fue posible cargar el catálogo de productos.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  return {
    products,
    loading,
    error,
    retry: loadProducts,
  };
}

export type UsePuntoVentaProductsReturn =
  ReturnType<typeof usePuntoVentaProducts>;
  