import { HttpException, HttpStatus } from '@nestjs/common';

export interface PurchaseReversalConflictDetail {
  sku: string;
  productVariantId?: string | null;
  inventoryDetailId: string;
  branchId?: string | null;
  reversalQuantity: number;
  physicalStock: number;
  reservedStock: number;
  availableStock: number;
  deficit: number;
}

export class PurchaseReversalConflictException extends HttpException {
  constructor(
    public readonly conflictDetails: PurchaseReversalConflictDetail,
    message?: string,
  ) {
    const defaultMessage =
      message ||
      `No se puede revertir la compra: la variante SKU ${conflictDetails.sku} tiene ${conflictDetails.reservedStock} unidades comprometidas en reservas activas y ${conflictDetails.physicalStock} unidades físicas, dejando solo ${conflictDetails.availableStock} disponibles para revertir ${conflictDetails.reversalQuantity} (déficit de ${conflictDetails.deficit} unidades).`;

    super(
      {
        statusCode: HttpStatus.CONFLICT,
        error: 'Conflict',
        code: 'PURCHASE_REVERSAL_STOCK_DEFICIT',
        message: defaultMessage,
        details: conflictDetails,
      },
      HttpStatus.CONFLICT,
    );
  }
}

