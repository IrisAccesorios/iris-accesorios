import { ConflictException } from '@nestjs/common';

export interface InsufficientStockDetails {
  variantId?: string;
  productVariantId?: string;
  sku?: string;
  requestedQuantity: number;
  availableStock: number;
  physicalStock?: number;
  reservedStock?: number;
}

export class InsufficientStockException extends ConflictException {
  constructor(message: string, details?: InsufficientStockDetails) {
    super({
      statusCode: 409,
      code: 'INSUFFICIENT_STOCK',
      message,
      details,
    });
  }
}
