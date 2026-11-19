export interface InventoryAvailabilityQuery {
  productId: string;
  variantId?: string | null;
  productVariantId?: string | null;
  branchId?: string | null;
  warehouseId?: string | null;
}

export interface InventoryAvailabilityResult {
  productId: string;
  variantId: string;
  productVariantId?: string;
  inventoryDetailId: string;
  sku: string;
  size: string;
  color: string;
  branchId: string | null;
  physicalStock: number;
  reservedStock: number;
  availableStock: number;
  isAvailable: boolean;
  status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
  asOf: string;
}

export interface CreateStockReservationDto {
  orderId: string;
  orderItemId?: string | null;
  productId: string;
  variantId?: string | null;
  productVariantId?: string | null;
  quantity: number;
  expiresAt: Date;
  branchId?: string | null;
}

export interface ReservationReleaseResult {
  released: boolean;
  reservationId: string;
  releasedQuantity: number;
  status: string;
}

export interface AmbiguousHistoricalReservationReport {
  totalAmbiguous: number;
  totalBackfilled: number;
  ambiguousReservations: Array<{
    id: string;
    orderId: string;
    productId: string;
    quantity: number;
    status: string;
    reason: string;
  }>;
}

export interface ReservationExpirationResult {
  evaluatedCount: number;
  expiredCount: number;
  skippedCount: number;
  releasedReservedTotal: number;
  durationMs: number;
  batchCount: number;
}

export interface InventoryReconciliationItem {
  inventoryId: string;
  productId: string | null;
  previousReserved: number;
  expectedReserved: number;
  drift: number;
  reconciled: boolean;
}

export interface InventoryReconciliationResult {
  totalEvaluated: number;
  totalReconciled: number;
  totalDriftDetected: number;
  items: InventoryReconciliationItem[];
  durationMs: number;
}

export interface InventoryDriftReport {
  hasDrift: boolean;
  totalDrift: number;
  evaluatedInventories: number;
  divergentInventories: Array<{
    inventoryId: string;
    actualReserved: number;
    expectedReserved: number;
    drift: number;
  }>;
}

export interface BatchNetAvailabilityQuery {
  variantIds?: string[];
  productVariantIds?: string[];
  productIds?: string[];
  branchId?: string | null;
}

export interface VariantNetAvailabilityResult {
  variantId: string;
  productId: string;
  inventoryDetailId: string;
  sku: string;
  branchId: string | null;
  physicalStock: number;
  minStock: number;
  activeReservations: number;
  netStock: number;
  isAvailable: boolean;
  stockStatus: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
}

export interface ProductNetAvailabilityResult {
  productId: string;
  branchId: string | null;
  totalNetStock: number;
  totalPhysicalStock: number;
  totalActiveReservations: number;
  inStock: boolean;
  availability: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
  variants: VariantNetAvailabilityResult[];
}


