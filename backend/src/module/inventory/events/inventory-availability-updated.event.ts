import * as crypto from 'crypto';

export type InventoryAvailabilityChangeReason =
  | 'RESERVATION_CREATED'
  | 'RESERVATION_RELEASED'
  | 'RESERVATION_CONSUMED'
  | 'RESERVATION_EXPIRED'
  | 'STOCK_ADJUSTED'
  | 'STOCK_MUTATED';

export class InventoryAvailabilityUpdatedEvent {
  readonly eventId: string;
  readonly inventoryId: string;
  readonly productId: string | null;
  readonly productVariantId?: string | null;
  readonly branchId?: string | null;
  readonly quantity: number;
  readonly reservedStock: number;
  readonly reason: InventoryAvailabilityChangeReason;
  readonly occurredAt: Date;
  readonly version?: number;

  constructor(payload: {
    eventId?: string;
    inventoryId: string;
    productId: string | null;
    productVariantId?: string | null;
    branchId?: string | null;
    quantity: number;
    reservedStock: number;
    reason: InventoryAvailabilityChangeReason;
    occurredAt?: Date;
    version?: number;
  }) {
    this.eventId = payload.eventId ?? crypto.randomUUID();
    this.inventoryId = payload.inventoryId;
    this.productId = payload.productId;
    this.productVariantId = payload.productVariantId;
    this.branchId = payload.branchId ?? null;
    this.quantity = payload.quantity;
    this.reservedStock = payload.reservedStock;
    this.reason = payload.reason;
    this.occurredAt = payload.occurredAt ?? new Date();
    this.version = payload.version;
  }
}
