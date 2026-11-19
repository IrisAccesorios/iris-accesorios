import {
  http,
  HttpResponse,
} from "msw";

import { mockNotifications } from "./notifications.mock";

const BACKEND_API_URL =
  process.env.BACKEND_API_URL?.replace(/\/+$/, "") ??
  "http://localhost:3000/api/v1";

const NOTIFICATIONS_ENDPOINT =
  `${BACKEND_API_URL}/notifications`;

interface NotificationQueryFilters {
  module: string | null;
  priority: string | null;
  status: string | null;
}

/**
 * Ordena las notificaciones desde la más reciente
 * hasta la más antigua.
 */
function sortNotifications() {
  return [...mockNotifications].sort(
    (first, second) =>
      new Date(second.createdAt).getTime() -
      new Date(first.createdAt).getTime(),
  );
}

/**
 * Obtiene los filtros enviados mediante query params.
 */
function getFilters(
  url: URL,
): NotificationQueryFilters {
  return {
    module: url.searchParams.get("module"),
    priority: url.searchParams.get("priority"),
    status: url.searchParams.get("status"),
  };
}

/**
 * Aplica los filtros del panel:
 * - módulo
 * - prioridad
 * - estado
 */
function applyFilters(
  notifications: typeof mockNotifications,
  filters: NotificationQueryFilters,
) {
  return notifications.filter((notification) => {
    const matchesModule =
      !filters.module ||
      notification.module === filters.module;

    const matchesPriority =
      !filters.priority ||
      notification.priority === filters.priority;

    const matchesStatus =
      !filters.status ||
      notification.status === filters.status;

    return (
      matchesModule &&
      matchesPriority &&
      matchesStatus
    );
  });
}

/**
 * Pagina una colección de notificaciones.
 */
function paginateNotifications(
  notifications: typeof mockNotifications,
  page: number,
  limit: number,
) {
  const total = notifications.length;

  const totalPages =
    total === 0
      ? 0
      : Math.ceil(total / limit);

  const startIndex =
    (page - 1) * limit;

  const items = notifications.slice(
    startIndex,
    startIndex + limit,
  );

  return {
    items,
    meta: {
      page,
      limit,
      total,
      totalPages,
    },
  };
}

/**
 * Obtiene la cantidad global de notificaciones
 * que todavía no han sido leídas.
 *
 * Este contador es utilizado por la campana
 * del header.
 */
function getUnreadCount(): number {
  return mockNotifications.filter(
    (notification) => !notification.isRead,
  ).length;
}

export const notificationsHandlers = [
  /**
   * FR-NOTIF-01
   *
   * Contador global de notificaciones no leídas.
   *
   * GET /notifications/unread/count
   */
  http.get(
    `${NOTIFICATIONS_ENDPOINT}/unread/count`,
    () => {
      return HttpResponse.json({
        count: getUnreadCount(),
      });
    },
  ),

  /**
   * FR-NOTIF-02 / FR-NOTIF-07 / FR-NOTIF-09
   *
   * Obtiene las notificaciones no leídas.
   *
   * Soporta:
   * - module
   * - priority
   * - status
   * - page
   * - limit
   *
   * GET /notifications/unread
   */
  http.get(
    `${NOTIFICATIONS_ENDPOINT}/unread`,
    ({ request }) => {
      const url = new URL(request.url);

      const page = Number(
        url.searchParams.get("page") ?? "1",
      );

      const limit = Number(
        url.searchParams.get("limit") ?? "5",
      );

      const filters =
        getFilters(url);

      const unreadNotifications =
        sortNotifications().filter(
          (notification) =>
            !notification.isRead,
        );

      const filteredNotifications =
        applyFilters(
          unreadNotifications,
          filters,
        );

      const paginatedResponse =
        paginateNotifications(
          filteredNotifications,
          page,
          limit,
        );

      return HttpResponse.json(
        paginatedResponse,
      );
    },
  ),

  /**
   * FR-NOTIF-05 / FR-NOTIF-07 / FR-NOTIF-09
   *
   * Obtiene todas las notificaciones.
   *
   * Soporta:
   * - module
   * - priority
   * - status
   * - page
   * - limit
   *
   * GET /notifications
   */
  http.get(
    NOTIFICATIONS_ENDPOINT,
    ({ request }) => {
      const url = new URL(request.url);

      const page = Number(
        url.searchParams.get("page") ?? "1",
      );

      const limit = Number(
        url.searchParams.get("limit") ?? "10",
      );

      const filters =
        getFilters(url);

      const sortedNotifications =
        sortNotifications();

      const filteredNotifications =
        applyFilters(
          sortedNotifications,
          filters,
        );

      const paginatedResponse =
        paginateNotifications(
          filteredNotifications,
          page,
          limit,
        );

      return HttpResponse.json(
        paginatedResponse,
      );
    },
  ),

  /**
   * FR-NOTIF-03
   *
   * Marca una notificación individual
   * como leída.
   *
   * PATCH /notifications/:id/read
   */
  http.patch(
    `${NOTIFICATIONS_ENDPOINT}/:id/read`,
    ({ params }) => {
      const id =
        typeof params.id === "string"
          ? params.id
          : params.id?.[0];

      const notification =
        mockNotifications.find(
          (item) => item.id === id,
        );

      if (!notification) {
        return HttpResponse.json(
          {
            message:
              "Notificación no encontrada.",
          },
          {
            status: 404,
          },
        );
      }

      if (!notification.isRead) {
        notification.isRead = true;
        notification.readAt =
          new Date().toISOString();
      }

      return HttpResponse.json({
        unreadCount:
          getUnreadCount(),
      });
    },
  ),

  /**
   * FR-NOTIF-03
   *
   * Marca todas las notificaciones
   * como leídas.
   *
   * PATCH /notifications/read-all
   */
  http.patch(
    `${NOTIFICATIONS_ENDPOINT}/read-all`,
    () => {
      const readAt =
        new Date().toISOString();

      mockNotifications.forEach(
        (notification) => {
          if (!notification.isRead) {
            notification.isRead = true;
            notification.readAt = readAt;
          }
        },
      );

      return HttpResponse.json({
        unreadCount: 0,
      });
    },
  ),
];