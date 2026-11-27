"use client";

import type {
  NotificationItem,
} from "@/features/notificaciones/types/notification.types";

interface NotificationsTableProps {
  notifications: NotificationItem[];

  selectedNotificationIds: string[];

  isMarkingAsRead: boolean;

  onToggleNotification: (
    notificationId: string,
  ) => void;

  onToggleSelectAll: () => void;

  onRequestMarkSelectedAsRead: () => void;

  onNotificationClick: (
  notification: NotificationItem,
) => void;
}

function formatDateTime(
  value: string,
): {
  date: string;
  time: string;
} {
  const date = new Date(value);

  return {
    date: new Intl.DateTimeFormat(
      "es-SV",
      {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      },
    ).format(date),

    time: new Intl.DateTimeFormat(
      "es-SV",
      {
        hour: "2-digit",
        minute: "2-digit",
      },
    ).format(date),
  };
}

function getPriorityLabel(
  priority: NotificationItem["priority"],
): string {
  switch (priority) {
    case "HIGH":
      return "Alta";

    case "MEDIUM":
      return "Media";

    case "LOW":
      return "Baja";

    default:
      return "Sin prioridad";
  }
}

function getPriorityClasses(
  priority: NotificationItem["priority"],
): string {
  switch (priority) {
    case "HIGH":
      return "bg-red-100 text-red-700";

    case "MEDIUM":
      return "bg-yellow-100 text-yellow-700";

    case "LOW":
      return "bg-green-100 text-green-700";

    default:
      return "bg-gray-100 text-gray-700";
  }
}

function getStatusLabel(
  status: NotificationItem["status"],
): string {
  switch (status) {
    case "NEW":
      return "Nuevo";

    case "IN_REVIEW":
      return "En revisión";

    case "RESOLVED":
      return "Resuelto";

    default:
      return "Sin prioridad";
  }
}

function getStatusClasses(
  status: NotificationItem["status"],
): string {
  switch (status) {
    case "NEW":
      return "bg-blue-100 text-blue-700";

    case "IN_REVIEW":
      return "bg-yellow-100 text-yellow-700";

    case "RESOLVED":
      return "bg-green-100 text-green-700";

    default:
      return "bg-gray-100 text-gray-700";
  }
}

function getModuleLabel(
  moduleValue: NotificationItem["module"],
): string {
  switch (moduleValue) {
    case "ORDERS":
      return "Pedidos";

    case "INVENTORY":
      return "Inventarios";

    case "CUSTOMERS":
      return "Clientes";

    default:
      return "Sin módulo";
  }
}

export function NotificationsTable({
  notifications,
  selectedNotificationIds,
  isMarkingAsRead,
  onToggleNotification,
  onToggleSelectAll,
  onRequestMarkSelectedAsRead,
  onNotificationClick,
}: NotificationsTableProps) {
  const allSelected =
    notifications.length > 0 &&
    notifications.every(
      (notification) =>
        selectedNotificationIds.includes(
          notification.id,
        ),
    );

  const hasSelectedNotifications =
    selectedNotificationIds.length > 0;

  return (
    <div className="w-full">
      {/* Barra de acciones */}
      <div className="flex min-h-[52px] flex-wrap items-center gap-6 border-b border-gray-200 px-4 py-3">
        {/* Marcar todas */}
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-gray-700">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={onToggleSelectAll}
            disabled={
              notifications.length === 0
            }
            className="size-4 cursor-pointer accent-brand-primary disabled:cursor-not-allowed"
          />

          <span>
            Marcar todas
          </span>
        </label>

        {/* Marcar seleccionadas como leídas */}
        <label
          className={`flex items-center gap-2 text-sm font-medium ${
            hasSelectedNotifications
              ? "cursor-pointer text-gray-700"
              : "cursor-not-allowed text-gray-400"
          }`}
        >
          <input
            type="checkbox"
            checked={false}
            disabled={
              !hasSelectedNotifications ||
              isMarkingAsRead
            }
            onChange={() => {
              if (
                hasSelectedNotifications &&
                !isMarkingAsRead
              ) {
                onRequestMarkSelectedAsRead();
              }
            }}
            className="size-4 accent-brand-primary disabled:cursor-not-allowed"
          />

          <span>
            Marcar todas como leídas
          </span>
        </label>
      </div>

      {/* Tabla */}
      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[1050px] border-collapse">
          <thead className="bg-gray-50">
            <tr className="border-b border-gray-200">
              {/* Columna checkbox */}
              <th
                scope="col"
                aria-label="Seleccionar"
                className="w-12 px-4 py-3"
              />

              <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">
                ID
              </th>

              <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">
                Notificación
              </th>

              <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">
                Módulo
              </th>

              <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">
                Prioridad
              </th>

              <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">
                Estado
              </th>

              <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">
                Fecha
              </th>

              <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">
                Hora
              </th>
            </tr>
          </thead>

          <tbody>
            {notifications.map(
              (notification) => {
                const {
                  date,
                  time,
                } = formatDateTime(
                  notification.createdAt,
                );

                const isSelected =
                  selectedNotificationIds.includes(
                    notification.id,
                  );

                return (
                  <tr
                    key={notification.id}
                    onClick={() =>
                      onNotificationClick(notification)
                    }
                    className={`cursor-pointer border-b border-gray-100 transition last:border-b-0 hover:bg-gray-50 ${
                      isSelected
                        ? "bg-brand-background"
                        : !notification.isRead
                          ? "bg-brand-background/40"
                          : "bg-white"
                    }`}
                  >
                    {/* Checkbox de fila */}
                    <td className="w-12 px-4 py-4">
                      <input
                        type="checkbox"
                        aria-label={`Seleccionar ${notification.title}`}
                        checked={isSelected}
                        onClick={(event) => {
                          event.stopPropagation();
                        }}
                        onChange={() =>
                          onToggleNotification(notification.id)
                        }
                        className="size-4 cursor-pointer accent-brand-primary"
                      />
                    </td>

                    {/* ID */}
                    <td className="whitespace-nowrap px-4 py-4 text-sm text-gray-600">
                      {notification.id}
                    </td>

                    {/* Notificación */}
                    <td className="max-w-[360px] px-4 py-4">
                      <div className="flex items-start gap-2">
                        {!notification.isRead && (
                          <span
                            aria-label="No leída"
                            className="mt-2 size-2 shrink-0 rounded-full bg-brand-primary"
                          />
                        )}

                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-gray-900">
                            {
                              notification.title
                            }
                          </p>

                          <p className="mt-1 line-clamp-2 text-xs text-gray-500">
                            {
                              notification.message
                            }
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Módulo */}
                    <td className="whitespace-nowrap px-4 py-4 text-sm text-gray-700">
                      {getModuleLabel(
                        notification.module,
                      )}
                    </td>

                    {/* Prioridad */}
                    <td className="whitespace-nowrap px-4 py-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${getPriorityClasses(
                          notification.priority,
                        )}`}
                      >
                        {getPriorityLabel(
                          notification.priority,
                        )}
                      </span>
                    </td>

                    {/* Estado */}
                    <td className="whitespace-nowrap px-4 py-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${getStatusClasses(
                          notification.status,
                        )}`}
                      >
                        {getStatusLabel(
                          notification.status,
                        )}
                      </span>
                    </td>

                    {/* Fecha */}
                    <td className="whitespace-nowrap px-4 py-4 text-sm text-gray-600">
                      {date}
                    </td>

                    {/* Hora */}
                    <td className="whitespace-nowrap px-4 py-4 text-sm text-gray-600">
                      {time}
                    </td>
                  </tr>
                );
              },
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}