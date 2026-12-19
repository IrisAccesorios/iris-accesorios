import type { PaginationMetadata } from "@/types/pagination.types";

export interface Proveedor {
  id: string;
  provider: string;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  nrc?: string | null;
  taxpayerType?: string | null;
  nit?: string | null;
  economicActivity?: string | null;
}

export interface BackendSupplier {
  id: string;
  name: string;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  nrc?: string | null;
  taxpayerType?: string | null;
  nit?: string | null;
  economicActivity?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PaginationMeta = PaginationMetadata;

export interface BackendSuppliersResponse {
  data: BackendSupplier[];
  meta: PaginationMeta;
}

export interface ProveedoresResponse {
  data: Proveedor[];
  pagination: PaginationMeta;
}

export interface ProveedorMutationResponse {
  status: number;
  data: unknown;
}

export interface ApiErrorPayload {
  message?: string | string[];
  error?: string;
  statusCode?: number;
}

