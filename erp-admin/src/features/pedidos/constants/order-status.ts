import type { OrderStatus } from "@/features/pedidos/types/orders";

export const statusColors: Record<OrderStatus, { backgroundColor: string; color: string }> = {
  NEW: { backgroundColor: "#DBEAFE", color: "#1D4ED8" },
  PENDING: { backgroundColor: "#FEF3C7", color: "#A16207" },
  ON_ROUTE: { backgroundColor: "#EDE9FE", color: "#6D28D9" },
  READY_FOR_PICKUP: { backgroundColor: "#D1FAE5", color: "#047857" },
  DELIVERED: { backgroundColor: "#DCFCE7", color: "#15803D" },
  CANCELLED: { backgroundColor: "#FEE2E2", color: "#DC2626" },
};

export const statusLabels: Record<OrderStatus, string> = {
  NEW: "Nuevo",
  PENDING: "Pendiente",
  ON_ROUTE: "En ruta",
  READY_FOR_PICKUP: "Listo para retirar",
  DELIVERED: "Entregado",
  CANCELLED: "Cancelado",
};

export function getOrderStatusTransitions(
  currentStatus: OrderStatus,
  deliveryType?: string,
): OrderStatus[] {
  switch (currentStatus) {
    case "NEW":
      return ["PENDING", "CANCELLED"];
    case "PENDING":
      if (deliveryType === "HOME_DELIVERY") return ["ON_ROUTE", "CANCELLED"];
      if (deliveryType === "STORE_PICKUP" || deliveryType === "PICKUP") {
        return ["READY_FOR_PICKUP", "CANCELLED"];
      }
      return ["CANCELLED"];
    case "ON_ROUTE":
    case "READY_FOR_PICKUP":
      return ["DELIVERED", "CANCELLED"];
    default:
      return [];
  }
}
