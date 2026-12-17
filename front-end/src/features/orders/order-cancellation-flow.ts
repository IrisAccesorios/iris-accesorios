import type { OrderListItem } from "@/types/orders/order.types";

export const CANCELLATION_CONFIRM_LABEL = "Confirmar cancelación";
export const CANCELLATION_CANCEL_LABEL = "Volver";

export function getCancelOrderPath(orderNumber: string) {
  return `/customers/me/orders/${encodeURIComponent(orderNumber)}/cancel`;
}

export function isOrderCancellationAllowed(order: Pick<OrderListItem, "canCancel">) {
  return order.canCancel === true;
}

export function buildCancelOrderPayload(reason?: string) {
  const trimmedReason = reason?.trim();
  return trimmedReason ? { reason: trimmedReason } : {};
}

export function getCancellationErrorMessage(status: number) {
  switch (status) {
    case 400:
      return "No se pudo cancelar el pedido porque la solicitud no es válida.";
    case 401:
      return "Tu sesión expiró. Inicia sesión nuevamente para cancelar el pedido.";
    case 403:
      return "No tienes permiso para cancelar este pedido.";
    case 404:
      return "El pedido ya no está disponible para esta cuenta.";
    case 409:
      return "El pedido cambió de estado y ya no puede cancelarse.";
    default:
      return "No fue posible cancelar el pedido. Inténtalo nuevamente.";
  }
}

export function getCancellationSuccessMessage(financialStatus?: string | null) {
  return financialStatus === "REFUND_PENDING"
    ? "Pedido cancelado. Reembolso pendiente."
    : "Pedido cancelado correctamente.";
}

export function applyCancellationResult(
  order: OrderListItem,
  result: Pick<OrderListItem, "financialStatus"> = {},
) {
  return {
    ...order,
    status: "CANCELLED" as const,
    canCancel: false,
    financialStatus: result.financialStatus ?? order.financialStatus,
  };
}

export function shouldRefreshAfterCancellationError(status: number) {
  return status === 400 || status === 404 || status === 409;
}

export function canSubmitCancellation(isSubmitting: boolean) {
  return !isSubmitting;
}
