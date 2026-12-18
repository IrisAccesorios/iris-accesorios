import type { AdminOrderDetail, AdminOrderListItem, AdminOrdersResponse, OrderChannel, OrderDeliveryType } from "@/features/pedidos/types/orders";

export const ORDER_CHANNELS: ReadonlyArray<{ value: "" | OrderChannel; label: string }> = [
  { value: "", label: "Todos los canales" },
  { value: "ECOMMERCE", label: "Ecommerce" },
  { value: "POS", label: "POS" },
];

export const ORDER_DELIVERY_TYPES: ReadonlyArray<{ value: "" | OrderDeliveryType; label: string }> = [
  { value: "", label: "Todos los tipos de entrega" },
  { value: "HOME_DELIVERY", label: "Envío a domicilio" },
  { value: "STORE_PICKUP", label: "Retiro en tienda" },
  { value: "IN_STORE", label: "Venta en tienda" },
];

export function deliveryLabel(value: string | undefined): string {
  if (value === "HOME_DELIVERY") return "Envío a domicilio";
  if (value === "STORE_PICKUP" || value === "PICKUP") return "Retiro en tienda";
  if (value === "IN_STORE" || value === "POS") return "Venta en tienda";
  return value || "Tipo de entrega no disponible";
}

export function channelLabel(channel: OrderChannel): string {
  return channel === "POS" ? "POS" : "Ecommerce";
}

export function normalizeOrderDetail(detail: AdminOrderDetail): AdminOrderDetail {
  const existingItems = detail.items ?? [];
  if (detail.channel !== "POS" || existingItems.length > 0 || !detail.details) return { ...detail, items: existingItems };
  return {
    ...detail,
    items: detail.details.map((item) => ({
      id: item.id,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      subtotal: item.subtotal,
      sku: item.sku,
      size: null,
      color: null,
      product: item.itemName ? { commercialName: item.itemName } : null,
    })),
  };
}

export function isPos(order: Pick<AdminOrderListItem, "channel">): boolean {
  return order.channel === "POS";
}

export function getOrderRowKey(order: Pick<AdminOrderListItem, "channel" | "id">): string {
  return `${order.channel}-${order.id}`;
}

export function resetOrderPage<T extends { page: number }>(state: T, patch: Partial<T>): T {
  return { ...state, ...patch, page: 1 };
}

export function isLatestOrderRequest(requestId: number, latestRequestId: number, aborted = false): boolean {
  return !aborted && requestId === latestRequestId;
}

export function getOrdersViewState(result: AdminOrdersResponse | null, loading: boolean, error: string | null): "loading" | "error" | "empty" | "ready" {
  if (loading) return "loading";
  if (error) return "error";
  if (!result?.items.length) return "empty";
  return "ready";
}

export function getOrderDetailPresentation(order: Pick<AdminOrderDetail, "channel" | "canCancel" | "deliveryType">) {
  const pos = order.channel === "POS";
  return {
    channel: channelLabel(order.channel),
    delivery: deliveryLabel(order.deliveryType),
    showLogistics: !pos,
    showCancel: !pos && order.canCancel,
  };
}

export function buildAdminOrdersParams(filters: {
  page: number;
  search?: string;
  status?: string;
  channel?: "" | OrderChannel;
  deliveryType?: string;
}): URLSearchParams {
  const params = new URLSearchParams({ page: String(filters.page), limit: "10" });
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.status) params.set("status", filters.status);
  if (filters.channel) params.set("channel", filters.channel);
  if (filters.deliveryType) params.set("deliveryType", filters.deliveryType);
  return params;
}
