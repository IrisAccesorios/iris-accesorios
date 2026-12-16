import type { Proveedor } from "@/features/proveedores/types/proveedor.types";

export const SUPPLIER_PAGE_SIZE = 20;
export const SUPPLIER_SEARCH_DEBOUNCE_MS = 300;

export function createSupplierPageRequest(search: string, page: number) {
  return { search: search.trim(), page, limit: SUPPLIER_PAGE_SIZE };
}

export function isLatestSupplierRequest(requestId: number, latestRequestId: number): boolean {
  return requestId === latestRequestId;
}

export function mergeSupplierResults(current: readonly Proveedor[], incoming: readonly Proveedor[]): Proveedor[] {
  const byId = new Map(current.map((supplier) => [supplier.id, supplier]));
  for (const supplier of incoming) byId.set(supplier.id, supplier);
  return [...byId.values()];
}
