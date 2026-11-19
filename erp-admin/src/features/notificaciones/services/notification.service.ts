import type { NotificationFilters } from "@/features/notificaciones/types/notification-filters.types";

import type {
  MarkAllNotificationsAsReadResponse,
  MarkNotificationsAsReadResponse,
  NotificationItem,
  NotificationKpiCount,
  NotificationPaginationMeta,
  NotificationsResponse,
  UnreadNotificationCount,
} from "@/features/notificaciones/types/notification.types";

/**
 * Construye los parámetros utilizados para consultar
 * las notificaciones.
 */
function buildNotificationSearchParams(
  filters: NotificationFilters | undefined,
  page: number,
  limit: number,
): URLSearchParams {
  const searchParams = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    sortBy: "createdAt",
    sortOrder: "DESC",
  });

  if (filters?.module && filters.module !== "ALL") {
    searchParams.set("module", filters.module);
  }

  if (filters?.priority && filters.priority !== "ALL") {
    searchParams.set("priority", filters.priority);
  }

  if (filters?.status && filters.status !== "ALL") {
    searchParams.set("status", filters.status);
  }

  return searchParams;
}

/**
 * Normaliza las diferentes estructuras de respuesta
 * que pueden recibirse durante la transición de MSW
 * hacia el Backend real.
 */
function normalizeNotificationsResponse(
  value: unknown,
): NotificationsResponse {
  if (typeof value !== "object" || value === null) {
    throw new Error("La respuesta de notificaciones no es válida.");
  }

  const response = value as Record<string, unknown>;

  // Backend real:
  // {
  //   success: true,
  //   data: {
  //     items: [...],
  //     meta: {...},
  //     unreadCount: 1
  //   }
  // }
  if (
    typeof response.data === "object" &&
    response.data !== null
  ) {
    const data = response.data as Record<string, unknown>;

    if (
      Array.isArray(data.items) &&
      typeof data.meta === "object" &&
      data.meta !== null
    ) {
      const backendMeta = data.meta as Record<string, unknown>;

      return {
        items: data.items as NotificationItem[],
        meta: {
          total:
            typeof backendMeta.total === "number"
              ? backendMeta.total
              : typeof backendMeta.totalItems === "number"
                ? backendMeta.totalItems
                : 0,

          page:
            typeof backendMeta.page === "number"
              ? backendMeta.page
              : typeof backendMeta.currentPage === "number"
                ? backendMeta.currentPage
                : 1,

          limit:
            typeof backendMeta.limit === "number"
              ? backendMeta.limit
              : typeof backendMeta.itemsPerPage === "number"
                ? backendMeta.itemsPerPage
                : 20,

          totalPages:
            typeof backendMeta.totalPages === "number"
              ? backendMeta.totalPages
              : 0,

          unreadCount:
            typeof data.unreadCount === "number"
              ? data.unreadCount
              : 0,
        },
      };
    }

    // Compatibilidad con una posible respuesta anterior:
    // { data: { notifications: [...], meta: {...} } }
    if (
      Array.isArray(data.notifications) &&
      typeof data.meta === "object" &&
      data.meta !== null
    ) {
      return {
        items: data.notifications as NotificationItem[],
        meta: data.meta as NotificationPaginationMeta,
      };
    }
  }

  // Respuesta directa:
  // { notifications: [...], meta: {...} }
  if (
    Array.isArray(response.notifications) &&
    typeof response.meta === "object" &&
    response.meta !== null
  ) {
    return {
      items: response.notifications as NotificationItem[],
      meta: response.meta as NotificationPaginationMeta,
    };
  }

  // MSW:
  // { items: [...], meta: {...} }
  if (
    Array.isArray(response.items) &&
    typeof response.meta === "object" &&
    response.meta !== null
  ) {
    return {
      items: response.items as NotificationItem[],
      meta: response.meta as NotificationPaginationMeta,
    };
  }

  throw new Error(
    "La respuesta de notificaciones no es válida.",
  );
}

function normalizeKpiResponse(
  value: unknown,
): NotificationKpiCount {
  if (typeof value !== "object" || value === null) {
    throw new Error(
      "La respuesta del KPI no es válida.",
    );
  }

  const response = value as Record<string, unknown>;

  // Formato directo:
  // { count: 10 }
  if (typeof response.count === "number") {
    return {
      count: response.count,
    };
  }

  // Formato Backend:
  // {
  //   success: true,
  //   data: {
  //     count: 10
  //   }
  // }
  if (
    typeof response.data === "object" &&
    response.data !== null
  ) {
    const data = response.data as Record<
      string,
      unknown
    >;

    if (typeof data.count === "number") {
      return {
        count: data.count,
      };
    }
  }

  throw new Error(
    "La respuesta del KPI no es válida.",
  );
}

/**
 * Obtiene el contador global de notificaciones
 * no leídas.
 */
export async function getUnreadNotificationCount(
  signal?: AbortSignal,
): Promise<UnreadNotificationCount> {
  const response = await fetch(
    "/api/notifications/unread/count",
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );

  if (!response.ok) {
    throw new Error(
      "No se pudo obtener el contador de notificaciones.",
    );
  }

  const data: unknown = await response.json();

  if (
    typeof data !== "object" ||
    data === null ||
    !("count" in data) ||
    typeof data.count !== "number"
  ) {
    throw new Error(
      "La respuesta del contador de notificaciones no es válida.",
    );
  }

  return {
    count: data.count,
  };
}

/**
 * Obtiene todas las notificaciones.
 */
export async function getNotifications(
  filters: NotificationFilters,
  signal?: AbortSignal,
  page = 1,
  limit = 20,
): Promise<NotificationsResponse> {
  const searchParams =
    buildNotificationSearchParams(
      filters,
      page,
      limit,
    );

  const response = await fetch(
    `/api/notifications?${searchParams.toString()}`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );

  if (!response.ok) {
    throw new Error(
      "No se pudieron cargar las notificaciones.",
    );
  }

  const data: unknown = await response.json();

  return normalizeNotificationsResponse(data);
}

/**
 * Obtiene únicamente las notificaciones
 * no leídas.
 */
export async function getUnreadNotifications(
  signal?: AbortSignal,
  filters?: NotificationFilters,
  page = 1,
  limit = 5,
): Promise<NotificationsResponse> {
  const searchParams =
    buildNotificationSearchParams(
      filters,
      page,
      limit,
    );

  const response = await fetch(
    `/api/notifications/unread?${searchParams.toString()}`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );

  if (!response.ok) {
    throw new Error(
      "No se pudieron cargar las notificaciones no leídas.",
    );
  }

  const data: unknown = await response.json();

  return normalizeNotificationsResponse(data);
}

/**
 * Marca una notificación individual
 * como leída.
 */
export async function markNotificationAsRead(
  notificationId: string,
): Promise<NotificationItem> {
  const response = await fetch(
    `/api/notifications/${notificationId}/read`,
    {
      method: "PATCH",
      cache: "no-store",
    },
  );

  if (!response.ok) {
    throw new Error(
      "No se pudo marcar la notificación como leída.",
    );
  }

  const responseData: unknown =
    await response.json();

  if (
    typeof responseData !== "object" ||
    responseData === null ||
    !("data" in responseData) ||
    typeof responseData.data !== "object" ||
    responseData.data === null
  ) {
    throw new Error(
      "La respuesta al marcar la notificación no es válida.",
    );
  }

  return responseData.data as NotificationItem;
}

/**
 * Marca una selección de notificaciones
 * como leídas.
 *
 * Backend permite entre 1 y 100 IDs.
 */
export async function markNotificationsAsRead(
  notificationIds: string[],
): Promise<MarkNotificationsAsReadResponse> {
  if (notificationIds.length === 0) {
    throw new Error(
      "Debes seleccionar al menos una notificación.",
    );
  }

  const response = await fetch(
    "/api/notifications/read",
    {
      method: "PATCH",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        notificationIds,
      }),
    },
  );

  if (!response.ok) {
    throw new Error(
      "No se pudieron marcar las notificaciones seleccionadas como leídas.",
    );
  }

  return (await response.json()) as MarkNotificationsAsReadResponse;
}

/**
 * Marca globalmente todas las notificaciones
 * pendientes como leídas.
 */
export async function markAllNotificationsAsRead(): Promise<MarkAllNotificationsAsReadResponse> {
  const response = await fetch(
    "/api/notifications/read-all",
    {
      method: "PATCH",
      cache: "no-store",
    },
  );

  if (!response.ok) {
    throw new Error(
      "No se pudieron marcar todas las notificaciones como leídas.",
    );
  }

  return (await response.json()) as MarkAllNotificationsAsReadResponse;
}

/**
 * KPI: pedidos pendientes.
 */
export async function getPendingOrdersKpi(
  signal?: AbortSignal,
): Promise<NotificationKpiCount> {
  const response = await fetch(
    "/api/notifications/kpis/pending-orders",
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );

  if (!response.ok) {
    throw new Error(
      "No se pudo obtener el KPI de pedidos pendientes.",
    );
  }

  const data: unknown = await response.json();

  return normalizeKpiResponse(data);
}

/**
 * KPI: productos sin stock.
 */
export async function getOutOfStockProductsKpi(
  signal?: AbortSignal,
): Promise<NotificationKpiCount> {
  const response = await fetch(
    "/api/notifications/kpis/out-of-stock-products",
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );

  if (!response.ok) {
    throw new Error(
      "No se pudo obtener el KPI de productos sin stock.",
    );
  }

  const data: unknown = await response.json();

  return normalizeKpiResponse(data);
}