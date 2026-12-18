import type { PaginationMetadata } from "@/types/pagination.types";
import type { LegalAcceptanceRecord } from "@/components/ui/LegalAcceptanceHistory";

export type OrderStatus = "NEW" | "PENDING" | "ON_ROUTE" | "READY_FOR_PICKUP" | "DELIVERED" | "CANCELLED";
export type OrderChannel = "ECOMMERCE" | "POS";
export type OrderDeliveryType = "HOME_DELIVERY" | "STORE_PICKUP" | "IN_STORE";

export interface AdminOrderListItem {
  id: string;
  channel: OrderChannel;
  orderNumber: string;
  customerName: string;
  customerEmail: string | null;
  createdAt: string;
  total: string;
  deliveryType: OrderDeliveryType | string;
  status: OrderStatus;
  customerType: "REGISTERED" | "GUEST";
  paymentMethod: string | null;
  paymentStatus: string | null;
  canCancel: boolean;
}

export interface AdminOrdersResponse {
  items: AdminOrderListItem[];
  summary: { newOrders: number; inProcess: number; onRoute: number; totalSales?: number; ecommerceCount?: number; posCount?: number };
  meta: PaginationMetadata;
}

export interface AdminOrderDetail extends AdminOrderListItem {
  legalAcceptances?: LegalAcceptanceRecord[];
  subtotal: string;
  discountTotal: string;
  deliveryCost: string;
  totalAmount: string;
  customerId?: string | null;
  buyer: {
    fullName: string;
    email: string | null;
    phone: string | null;
    dui: string | null;
    registeredAt: string | null;
  };
  delivery?: {
    deliveryType: OrderDeliveryType | string;
    departmentName?: string | null;
    districtName?: string | null;
    city?: string | null;
    addressLine?: string | null;
    branchName?: string | null;
    branchAddress?: string | null;
  };
  payment: { method: string; status: string; amount: string; cardLastFour?: string | null; cardBrand?: string | null } | null;
  items: Array<{
    id: string;
    quantity: number;
    unitPrice: number;
    salePriceSnapshot?: number;
    discountSnapshot?: number;
    subtotal: number;
    sku?: string | null;
    size?: string | null;
    color?: string | null;
    product: { commercialName: string; images?: Array<{ imageUrl: string; sortOrder: number }> } | null;
  }>;
  details?: Array<{
    id: string;
    itemName?: string;
    sku?: string | null;
    quantity: number;
    unitPrice: number;
    subtotal: number;
    itemType?: string;
  }>;
  branch?: { id: string; name: string; code: string } | null;
  cashier?: { id: string; username?: string; firstName?: string; lastName?: string } | null;
}
