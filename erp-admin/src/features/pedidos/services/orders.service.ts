import { unwrapApiSuccess } from "@/lib/api-response";
import type { AdminOrderDetail, AdminOrdersResponse, OrderStatus } from "@/features/pedidos/types/orders";
import { normalizeOrderDetail } from "@/features/pedidos/utils/orders-view";

async function readJson(response: Response): Promise<unknown> {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const record = body as {
      message?: string;
      error?: { message?: string };
    } | null;
    throw new Error(
      record?.error?.message || record?.message ||
      `No se pudo completar la solicitud (HTTP ${response.status}).`,
    );
  }
  return body;
}

export async function listOrders(params: URLSearchParams, signal?: AbortSignal): Promise<AdminOrdersResponse> {
  const response = await fetch(`/api/orders?${params.toString()}`, { cache: "no-store", signal });
  return unwrapApiSuccess<AdminOrdersResponse>(await readJson(response));
}

export async function getOrder(orderNumber: string, signal?: AbortSignal): Promise<AdminOrderDetail> {
  const response = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}`, { cache: "no-store", signal });
  return normalizeOrderDetail(unwrapApiSuccess<AdminOrderDetail>(await readJson(response)));
}

export async function updateOrderStatus(
  orderNumber: string,
  status: OrderStatus,
  options?: { confirmPayment?: true },
): Promise<void> {
  const response = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, ...options }),
  });
  await readJson(response);
}
