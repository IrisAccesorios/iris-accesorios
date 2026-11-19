"use client";

import { useEffect, useState } from "react";

import { getUnreadNotificationCount } from "@/features/notificaciones/services/notification.service";

const NOTIFICATION_POLLING_INTERVAL = 30_000;

export function useNotificationCount(enabled: boolean) {
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const controller = new AbortController();
    let isActive = true;
    let isRequestInProgress = false;

    async function loadUnreadCount(): Promise<void> {
      if (isRequestInProgress) {
        return;
      }

      isRequestInProgress = true;

      try {
        const data = await getUnreadNotificationCount(controller.signal);

        if (isActive) {
          setUnreadCount(data.count);
        }
      } catch (error) {
        if (!isActive) {
          return;
        }

        console.error(
          "Error al cargar el contador de notificaciones:",
          error,
        );
      } finally {
        isRequestInProgress = false;
      }
    }

    // Primera consulta al montar el Topbar.
    void loadUnreadCount();

    // Consultar periódicamente para detectar
    // nuevas notificaciones generadas por Backend.
    const intervalId = window.setInterval(() => {
      // Evitar consultas innecesarias cuando
      // la pestaña del navegador no está visible.
      if (document.visibilityState === "visible") {
        void loadUnreadCount();
      }
    }, NOTIFICATION_POLLING_INTERVAL);

    // Al regresar a la pestaña, actualizar inmediatamente
    // sin esperar al siguiente intervalo.
    function handleVisibilityChange(): void {
      if (document.visibilityState === "visible") {
        void loadUnreadCount();
      }
    }

    document.addEventListener(
      "visibilitychange",
      handleVisibilityChange,
    );

    return () => {
      isActive = false;
      controller.abort();

      window.clearInterval(intervalId);

      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange,
      );
    };
  }, [enabled]);

  return {
    unreadCount,
    setUnreadCount,
  };
}
