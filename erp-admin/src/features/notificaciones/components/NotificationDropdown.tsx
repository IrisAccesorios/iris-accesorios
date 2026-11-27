"use client";

import { Clock, Mail } from "lucide-react";
import { useRouter } from "next/navigation";

import type { NotificationItem } from "@/features/notificaciones/types/notification.types";

interface NotificationDropdownProps {
  notifications: NotificationItem[];
  unreadCount: number;
  isLoading: boolean;
  isMarkingAllAsRead: boolean;
  onNotificationClick: (notification: NotificationItem) => void;
  onMarkAllAsRead: () => void;
  onClose: () => void;
}

function getRelativeTime(createdAt: string): string {
  const createdTime = new Date(createdAt).getTime();
  const now = Date.now();

  const minutes = Math.max(
    0,
    Math.floor((now - createdTime) / 60000),
  );

  if (minutes < 1) {
    return "ahora";
  }

  if (minutes < 60) {
    return `hace ${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);

  if (hours < 24) {
    return `hace ${hours} h`;
  }

  const days = Math.floor(hours / 24);

  return `hace ${days} d`;
}

export default function NotificationDropdown({
  notifications,
  unreadCount,
  isLoading,
  isMarkingAllAsRead,
  onNotificationClick,
  onMarkAllAsRead,
  onClose,
}: NotificationDropdownProps) {
  const router = useRouter();

  const handleViewAll = () => {
    onClose();
    router.push("/notificaciones");
  };

  const handleNotificationClick = (
    notification: NotificationItem,
  ) => {
    onClose();
    onNotificationClick(notification);
  };

  return (
    <div
      className="
        absolute
        right-[-3.25rem]
        top-full
        z-50
        mt-3
        w-[calc(100vw-2rem)]
        max-w-[520px]
        overflow-hidden
        rounded-md
        border
        border-gray-300
        bg-white
        shadow-lg

        sm:right-[-2rem]
        sm:w-[520px]

        lg:right-auto
        lg:left-1/2
        lg:-translate-x-[47%]
      "
    >
      <div className="flex items-start justify-between gap-3 bg-brand-background px-3 py-3 sm:items-center sm:px-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-gray-950">
            Notificaciones
          </h2>

          <p className="text-xs text-gray-700">
            {unreadCount} Sin leer
          </p>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllAsRead}
              disabled={isMarkingAllAsRead}
              className="mt-1 text-left text-xs font-medium text-brand-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isMarkingAllAsRead
                ? "Marcando..."
                : "Marcar todas como leídas"}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleViewAll}
          className="shrink-0 rounded-md bg-brand-primary px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-primary-hover"
        >
          Ver todas
        </button>
      </div>

      <div>
        {isLoading ? (
          <div className="px-4 py-6 text-center text-sm text-gray-500">
            Cargando notificaciones...
          </div>
        ) : notifications.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-gray-500">
            No hay notificaciones sin leer.
          </div>
        ) : (
          notifications.slice(0, 5).map((notification) => (
            <button
              key={notification.id}
              type="button"
              onClick={() =>
                handleNotificationClick(notification)
              }
              className="flex w-full gap-3 border-t border-gray-300 px-3 py-3 text-left transition-colors hover:bg-gray-50 sm:px-4"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-background">
                <Mail
                  size={18}
                  className="text-gray-800"
                  aria-hidden="true"
                />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <h3 className="break-words text-sm font-semibold leading-5 text-gray-950">
                    {notification.title}
                  </h3>

                  <div className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-gray-600">
                    <Clock
                      size={13}
                      aria-hidden="true"
                    />

                    <span>
                      {getRelativeTime(
                        notification.createdAt,
                      )}
                    </span>
                  </div>
                </div>

                <p className="mt-1 break-words text-xs leading-5 text-gray-700">
                  {notification.message}
                </p>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
}