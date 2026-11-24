export interface PuntoVentaProductCategory {
  readonly id: string | number;
  readonly name: string;
  readonly slug: string;
}

export interface PuntoVentaProduct {
  readonly id: string;
  readonly name: string;
  readonly sku: string;
  readonly price: number;
  readonly stock: number;
  readonly imageUrl: string | null;
  readonly available: boolean;
  readonly category: PuntoVentaProductCategory | null;
  readonly variants: readonly PuntoVentaProductVariant[];
}

export interface PuntoVentaProductVariant {
  readonly id: string;
  readonly productId: string;
  readonly sku: string;
  readonly name: string;
  readonly price: number;
  readonly stock: number;
  readonly attributes: Readonly<Record<string, string>>;
}

export interface PuntoVentaService {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly position: number;
  readonly imageUrl: string | null;
  readonly status: "ACTIVE" | "INACTIVE";
}

export interface CartLine {
  readonly id: string;
  readonly itemId: string;
  readonly variantId: string | null;
  readonly type: "PRODUCT" | "SERVICE";
  readonly name: string;
  readonly quantity: number;
  readonly unitPrice: number;
  readonly subtotal: number;
  readonly stock: number | null;
  readonly attributes: Readonly<Record<string, string>>;
  readonly notes?: string;
}

export interface Discount {
  readonly type: "PERCENTAGE" | "FIXED";
  readonly value: number;
}

export type PaymentMethod =
  | "CASH"
  | "CARD"
  | "TRANSFER";

export interface PosCheckoutRequest {
  readonly paymentMethod: PaymentMethod;
  readonly amountReceived?: number;
  readonly discountPercentage?: number;
  readonly items: readonly (
    | {
        readonly itemType: "PRODUCT";
        readonly productId: string;
        readonly variantId?: string;
        readonly quantity: number;
      }
    | {
        readonly itemType: "SERVICE";
        readonly serviceId: string;
        readonly unitPrice: number;
        readonly quantity: number;
        readonly notes?: string;
      }
  )[];
}

export interface PosCheckoutResult {
  readonly id: string;
  readonly saleNumber: string;
  readonly totalAmount: number;
  readonly amountReceived: number | null;
  readonly change: number;
  readonly status: string;
}

export interface PuntoVentaState {
  readonly search: string;
  readonly cart: readonly CartLine[];
  readonly discount: Discount | null;
  readonly paymentMethod: PaymentMethod | null;
}
