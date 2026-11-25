"use client";

import { Menu } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
} from "react";

import { canAccessRoute, type RouteAccess } from "@/constants/route-permissions";
import { useNotificationCount } from "@/features/notificaciones/hooks/useNotificationCount";
import {
  getUnreadNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from "@/features/notificaciones/services/notification.service";
import type { NotificationItem } from "@/features/notificaciones/types/notification.types";

import Breadcrumb from "./Breadcrumb";
import NotificationBell from "@/features/notificaciones/components/NotificationBell";
import NotificationDropdown from "@/features/notificaciones/components/NotificationDropdown";
import ProfileDropdown from "./ProfileDropdown";

import { NOTIFICATIONS_UPDATED_EVENT } from "@/features/notificaciones/constants/notifications";

interface TopbarProps {
  /**
   * Nombre del usuario obtenido por el Layout.
   */
  userName: string;
  routeAccess: RouteAccess;
  isSidebarOpen: boolean;
  onMenuClick: () => void;
}

export default function Topbar({
  userName,
  routeAccess,
  isSidebarOpen,
  onMenuClick,
}: TopbarProps) {
  const router = useRouter();
  const canReadNotifications = canAccessRoute("/notificaciones", routeAccess);

  const { unreadCount, setUnreadCount } =
    useNotificationCount(canReadNotifications);

  const [isNotificationsOpen, setIsNotificationsOpen] =
    useState(false);

  const [notifications, setNotifications] = useState<
    NotificationItem[]
  >([]);

  const [isLoadingNotifications, setIsLoadingNotifications] =
    useState(false);

  const [isMarkingAllAsRead, setIsMarkingAllAsRead] =
    useState(false);

  /**
   * Contiene tanto la campana como el dropdown.
   * Se utiliza para detectar clics fuera del componente.
   */
  const notificationsRef = useRef<HTMLDivElement>(null);

  /**
   * Cierra el dropdown al hacer clic fuera
   * o al presionar Escape.
   */
  useEffect(() => {
    if (!isNotificationsOpen) {
      return;
    }

    function handlePointerDown(event: PointerEvent): void {
      const target = event.target;

      if (!(target instanceof Node)) {
        return;
      }

      if (
        notificationsRef.current &&
        !notificationsRef.current.contains(target)
      ) {
        setIsNotificationsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        setIsNotificationsOpen(false);
      }
    }

    document.addEventListener(
      "pointerdown",
      handlePointerDown,
    );
    document.addEventListener(
      "keydown",
      handleKeyDown,
    );

    return () => {
      document.removeEventListener(
        "pointerdown",
        handlePointerDown,
      );
      document.removeEventListener(
        "keydown",
        handleKeyDown,
      );
    };
  }, [isNotificationsOpen]);

  /**
   * Carga las notificaciones no leídas
   * cuando se abre el dropdown.
   */
 useEffect(() => {
  if (!canReadNotifications || !isNotificationsOpen) {
    return;
  }

  const controller = new AbortController();

  async function loadNotifications(): Promise<void> {
    setIsLoadingNotifications(true);

    try {
      const data = await getUnreadNotifications(
        controller.signal,
      );

      setNotifications(data.items.slice(0, 5));

      // Sincronizar el contador con las notificaciones
      // obtenidas actualmente desde Backend.
      setUnreadCount(data.meta.unreadCount);
    } catch (error) {
      if (
        error instanceof Error &&
        error.name === "AbortError"
      ) {
        return;
      }

      console.error(
        "Error al cargar las notificaciones:",
        error,
      );
    } finally {
      setIsLoadingNotifications(false);
    }
  }

  void loadNotifications();

  return () => {
    controller.abort();
  };
}, [canReadNotifications, isNotificationsOpen, setUnreadCount]);
  

  useEffect(() => {
  if (!canReadNotifications) {
    return;
  }

  const handleNotificationsUpdated = async () => {
    try {
      const data = await getUnreadNotifications();

      setUnreadCount(data.meta.unreadCount);

      if (isNotificationsOpen) {
        setNotifications(
          data.items.slice(0, 5),
        );
      }
    } catch (error) {
      console.error(
        "Error al sincronizar el contador de notificaciones:",
        error,
      );
    }
  };

  window.addEventListener(
    NOTIFICATIONS_UPDATED_EVENT,
    handleNotificationsUpdated,
  );

  return () => {
    window.removeEventListener(
      NOTIFICATIONS_UPDATED_EVENT,
      handleNotificationsUpdated,
    );
  };
}, [
  canReadNotifications,
  isNotificationsOpen,
  setUnreadCount,
]);

async function handleNotificationClick(
  notification: NotificationItem,
): Promise<void> {
  try {
    // Marcar como leída únicamente si todavía está pendiente.
    if (!notification.isRead) {
      await markNotificationAsRead(
        notification.id,
      );
    }

    // Quitar inmediatamente del dropdown,
    // ya que este muestra únicamente notificaciones no leídas.
    setNotifications((current) =>
      current.filter(
        (item) => item.id !== notification.id,
      ),
    );

    // Sincronizar contador, tabla y demás componentes.
    window.dispatchEvent(
      new CustomEvent(
        NOTIFICATIONS_UPDATED_EVENT,
      ),
    );

    // Cerrar el dropdown.
    setIsNotificationsOpen(false);

    // Validar que exista un recurso relacionado.
    if (
      !notification.referenceId ||
      !notification.referenceType
    ) {
      return;
    }

    // Navegar según el recurso relacionado.
    switch (notification.referenceType) {
      case "CUSTOMER":
        router.push(
          `/clientes/${notification.referenceId}?returnTo=${encodeURIComponent(
            "/clientes",
          )}`,
        );
        break;

      case "ORDER":
        router.push(
          `/pedidos/${notification.referenceId}`,
        );
        break;

      case "PRODUCT":
        router.push(
          `/productos/${notification.referenceId}`,
        );
        break;

      default:
        break;
    }
  } catch (error) {
    console.error(
      "Error al procesar la notificación:",
      error,
    );
  }
}

  async function handleMarkAllAsRead(): Promise<void> {
    if (
      unreadCount === 0 ||
      isMarkingAllAsRead
    ) {
      return;
    }

    setIsMarkingAllAsRead(true);

    try {
      const result =
        await markAllNotificationsAsRead();

      setUnreadCount(result.unreadCount);

      // El dropdown muestra únicamente no leídas.
      setNotifications([]);
            window.dispatchEvent(
        new CustomEvent(NOTIFICATIONS_UPDATED_EVENT),
      );
    } catch (error) {
      console.error(
        "Error al marcar todas las notificaciones como leídas:",
        error,
      );
    } finally {
      setIsMarkingAllAsRead(false);
    }
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-gray-100 bg-white px-4 sm:h-20 sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-2 sm:gap-4">
        <button
          id="erp-sidebar-toggle"
          type="button"
          onClick={onMenuClick}
          aria-label="Abrir menú de navegación"
          aria-controls="erp-sidebar"
          aria-expanded={isSidebarOpen}
          className="flex size-10 shrink-0 items-center justify-center rounded-md text-gray-700 hover:bg-gray-100 lg:hidden"
        >
          <Menu
            size={24}
            aria-hidden="true"
          />
        </button>

        <div className="hidden min-w-0 sm:block">
          <Breadcrumb routeAccess={routeAccess} />
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-6">
        {canReadNotifications && <div
          ref={notificationsRef}
          className="relative"
        >
          <NotificationBell
            count={unreadCount}
            onClick={() =>
              setIsNotificationsOpen(
                (current) => !current,
              )
            }
          />

          {isNotificationsOpen && (
            <NotificationDropdown
              notifications={notifications}
              unreadCount={unreadCount}
              isLoading={isLoadingNotifications}
              isMarkingAllAsRead={
                isMarkingAllAsRead
              }
              onNotificationClick={
                handleNotificationClick
              }
              onMarkAllAsRead={
                handleMarkAllAsRead
              }
              onClose={() =>
                setIsNotificationsOpen(false)
              }
            />
          )}
        </div>}

        <ProfileDropdown name={userName} />
      </div>
    </header>
  );
}
