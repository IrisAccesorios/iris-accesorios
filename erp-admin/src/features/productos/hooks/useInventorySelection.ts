"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getInventory, getInventoryById } from "@/features/inventario/services/inventory.service";
import { mapInventoryToProductView } from "@/features/productos/mappers/inventory-product.mapper";
import type { InventoryProductView } from "@/features/productos/types/product-form.types";
import { isInventoryPublicationBlocked } from "@/features/productos/utils/inventory-publication";

interface UseInventorySelectionReturn {
  search: string;
  results: InventoryProductView[];
  selectedInventory: InventoryProductView | null;
  isLoading: boolean;
  error: string | null;
  hasSearched: boolean;
  setSearch: (value: string) => void;
  selectInventory: (inventoryId: string, candidate?: InventoryProductView) => Promise<boolean>;
  clearSelection: () => void;
  refresh: () => Promise<void>;
}

const INVENTORY_UNAVAILABLE_MESSAGE = "No pudimos consultar el inventario en este momento. Intenta nuevamente.";
const PUBLICATION_BLOCKED_MESSAGE = "Este inventario ya está publicado o no está disponible para publicar.";

export function useInventorySelection(): UseInventorySelectionReturn {
  const [search, setSearchState] = useState("");
  const [results, setResults] = useState<InventoryProductView[]>([]);
  const [selectedInventory, setSelectedInventory] = useState<InventoryProductView | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const requestId = useRef(0);

  const loadResults = useCallback(async (normalizedSearch: string, currentRequest: number) => {
    try {
      const response = await getInventory({ search: normalizedSearch, page: 1, limit: 10 });
      if (currentRequest !== requestId.current) return;
      setResults(response.data.flatMap((inventory) => {
        if (!inventory || typeof inventory.id !== "string" || typeof inventory.productName !== "string") return [];
        return [{ inventoryId: inventory.id, name: inventory.productName, brand: inventory.brand, supplier: inventory.supplier?.name ?? "Sin proveedor", category: inventory.category?.name ?? "Sin categoría", inventoryStatus: inventory.status, totalStock: inventory.totalStock, isPublished: inventory.isPublished, canPublish: inventory.canPublish, catalogProductId: inventory.catalogProductId, variants: [] }];
      }));
      setHasSearched(true);
    } catch (caughtError) {
      if (currentRequest !== requestId.current) return;
      setResults([]); setHasSearched(true); setError(getInventoryErrorMessage(caughtError));
    } finally {
      if (currentRequest === requestId.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const normalizedSearch = search.trim();
    if (normalizedSearch.length < 2) {
      setResults([]); setHasSearched(false); setIsLoading(false); setError(null);
      return;
    }
    const currentRequest = ++requestId.current;
    const timeoutId = window.setTimeout(() => { setIsLoading(true); setError(null); void loadResults(normalizedSearch, currentRequest); }, 400);
    return () => window.clearTimeout(timeoutId);
  }, [loadResults, search]);

  const refresh = useCallback(async () => {
    const normalizedSearch = search.trim();
    if (normalizedSearch.length < 2) return;
    const currentRequest = ++requestId.current;
    setIsLoading(true); setError(null);
    await loadResults(normalizedSearch, currentRequest);
  }, [loadResults, search]);

  const selectInventory = useCallback(async (inventoryId: string, candidate?: InventoryProductView): Promise<boolean> => {
    if (candidate && isInventoryPublicationBlocked(candidate)) {
      setSelectedInventory(null); setError(PUBLICATION_BLOCKED_MESSAGE); return false;
    }
    setIsLoading(true); setError(null);
    try {
      const response = await getInventoryById(inventoryId);
      if (!response.data) throw new Error(INVENTORY_UNAVAILABLE_MESSAGE);
      const inventory = mapInventoryToProductView(response.data);
      if (isInventoryPublicationBlocked(inventory)) {
        setSelectedInventory(null); setError(PUBLICATION_BLOCKED_MESSAGE); return false;
      }
      if (inventory.inventoryStatus === "OUT_OF_STOCK") {
        setSelectedInventory(null); setError("El inventario seleccionado no tiene stock disponible."); return false;
      }
      setSelectedInventory(inventory); setResults([]); setSearchState(""); setHasSearched(false); return true;
    } catch (caughtError) {
      setError(getInventoryErrorMessage(caughtError)); return false;
    } finally { setIsLoading(false); }
  }, []);

  return { search, results, selectedInventory, isLoading, error, hasSearched, setSearch: setSearchState, selectInventory, clearSelection: () => setSelectedInventory(null), refresh };
}

function getInventoryErrorMessage(error: unknown): string {
  if (!(error instanceof Error) || error.message.includes("Cannot read properties") || error.message.includes("undefined") || error.message.includes("null")) return INVENTORY_UNAVAILABLE_MESSAGE;
  return error.message;
}
