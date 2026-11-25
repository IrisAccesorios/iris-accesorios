import type { PaginationMetadata } from "@/types/pagination.types";
import type { VariantAttributes } from "@/types/variant-attributes.types";
import type { PurchaseCatalog } from "./purchase-variant.types";

export type PurchaseType = "NUEVO_PRODUCTO" | "REABASTECIMIENTO";
export type ProductGender = "FEMALE" | "MALE" | "UNISEX";

export interface PurchaseVariantResponse extends VariantAttributes {
  id: string;
  sku: string;
  inventoryDetailId?: string | null;
  quantity: number;
  unitCost: number;
  subtotal: number;
}

export interface PurchaseResponse {
  id: string;
  reference: string;
  type: PurchaseType;
  productName: string;
  brand?: string;
  categoryId?: number;
  gender?: ProductGender | null;
  catalogContext?: string | null;
  inventoryId?: string | null;
  purchaseDate: string;
  totalAmount: number;
  totalQuantity: number;
  invoiceUrl: string | null;
  status: "COMPLETED";
  supplier: { id: string; name: string };
  items: PurchaseVariantResponse[];
  createdBy: { id: string; firstName: string; lastName: string };
  createdAt: string;
  deletedAt: string | null;
}

export interface UpdatePurchaseRequest {
  supplierId?: string;
  purchaseDate?: string;
  productName?: string;
  categoryId?: number;
  brand?: string;
  gender?: ProductGender | null;
  invoiceUrl?: string | null;
  variants?: UpdatePurchaseVariantRequest[];
  removedItemIds?: string[];
}

export interface UpdatePurchaseVariantRequest extends Partial<CreatePurchaseVariantRequest> {
  /**
   * Solo existe para variantes persistidas pertenecientes a la compra.
   * Las filas creadas localmente durante la edición se envían sin `id`.
   */
  id?: string;
}

export interface PurchasesQuery {
  search?: string;
  page: number;
  limit: number;
}

export type PurchasesPaginationMetadata = PaginationMetadata;

export interface PurchasesTransportResult {
  data: PurchaseResponse[];
  metadata: PurchasesPaginationMetadata;
}

export interface CreatePurchaseVariantRequest extends VariantAttributes {
  quantity: number;
  unitCost: number;
}

export interface CreateNewProductPurchaseRequest {
  supplierId: string;
  purchaseDate: string;
  productName: string;
  categoryId: number;
  brand: string;
  gender: ProductGender | null;
  catalogContext?: PurchaseCatalog;
  invoiceUrl: string;
  variants: CreatePurchaseVariantRequest[];
}

export interface RestockExistingVariantRequest {
  inventoryDetailId: string;
  quantity: number;
  unitCost: number;
}

export interface CreateRestockPurchaseRequest {
  supplierId: string;
  inventoryId: string;
  purchaseDate: string;
  invoiceUrl: string;
  catalogContext?: PurchaseCatalog;
  existingVariants: RestockExistingVariantRequest[];
  newVariants: CreatePurchaseVariantRequest[];
}

export interface InvoiceUploadResponse {
  invoiceUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface RestockInventoryOption {
  id: string;
  productName: string;
  sku: string;
}

export interface RestockPreviewDetail extends VariantAttributes {
  inventoryDetailId: string;
  sku: string;
  currentStock?: number;
  physicalStock?: number;
  reservedStock?: number;
  availableStock?: number;
  currentUnitCost: number;
}

export interface RestockPreviewResponse {
  inventory: {
    id: string;
    productName: string;
    brand: string;
    category: { id: string | number; name: string };
  };
  details: RestockPreviewDetail[];
}
