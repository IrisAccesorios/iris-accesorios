import { DteType } from '../enums/dte-type.enum';
import { PosOrderSummaryDto } from '../dto/pos-order-summary.dto';
import { PosItemType } from '../enums/pos-item-type.enum';
import { TaxClassification } from '../enums/tax-classification.enum';

export interface DteCustomerSnapshot {
  customerId: string;
  fullName: string;
  dui?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface DteLineItemSnapshot {
  id: string;
  itemType: PosItemType;
  productId?: string | null;
  variantId?: string | null;
  serviceId?: string | null;
  itemName: string;
  sku?: string | null;
  unitPrice: number;
  quantity: number;
  originalSubtotal: number;
  discountAmount: number;
  subtotal: number;
  taxClassification: TaxClassification;
  taxableBase: number;
  taxIncluded: number;
  notes?: string | null;
}

/**
 * Contrato desacoplado para consumo asíncrono del futuro módulo DTE (Facturación Electrónica).
 */
export interface DteBillingPayload {
  saleId: string;
  saleNumber: string;
  branchId?: string | null;
  dteType: DteType;
  customerSnapshot?: DteCustomerSnapshot | null;
  summary: PosOrderSummaryDto;
  lines: DteLineItemSnapshot[];
  issuedAt: Date;
}
