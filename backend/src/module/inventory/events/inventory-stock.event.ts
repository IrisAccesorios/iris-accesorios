export class InventoryStockEvent {
  readonly eventId: string;
  readonly inventoryId: string;
  readonly productId: string;
  readonly productName?: string;
  readonly currentStock: number;
  readonly minStock: number;
  readonly eventType: 'INVENTORY_LOW_STOCK' | 'INVENTORY_OUT_OF_STOCK';
  readonly changedAt: Date;

  constructor(payload: {
    eventId?: string;
    inventoryId: string;
    productId: string;
    productName?: string;
    currentStock: number;
    minStock: number;
    eventType: 'INVENTORY_LOW_STOCK' | 'INVENTORY_OUT_OF_STOCK';
    changedAt?: Date;
  }) {
    this.eventId = payload.eventId ?? crypto.randomUUID();
    this.inventoryId = payload.inventoryId;
    this.productId = payload.productId;
    this.productName = payload.productName;
    this.currentStock = payload.currentStock;
    this.minStock = payload.minStock;
    this.eventType = payload.eventType;
    this.changedAt = payload.changedAt ?? new Date();
  }
}
