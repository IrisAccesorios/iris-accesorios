"use client";

import {
  useCallback,
  useEffect,
  useState,
} from "react";

import { useRouter } from "next/navigation";

import {
  PackageX,
  ShoppingCart,
} from "lucide-react";

import { NotificationFilters } from "@/features/notificaciones/components/NotificationFilters";
import { NotificationKpiCard } from "@/features/notificaciones/components/NotificationKpiCard";
import { NotificationsError } from "@/features/notificaciones/components/NotificationsError";
import { NotificationsTable } from "@/features/notificaciones/components/NotificationsTable";
import { NotificationsPagination } from "@/features/notificaciones/components/NotificationsPagination";
import { NotificationsEmptyState } from "@/features/notificaciones/components/NotificationsEmptyState";
import { MarkAllNotificationsModal } from "@/features/notificaciones/components/MarkAllNotificationsModal";
import { NotificationsUpdatedModal } from "@/features/notificaciones/components/NotificationsUpdatedModal";

import {
  NotificationTabs,
  type NotificationTab,
} from "@/features/notificaciones/components/NotificationTabs";

import {
  getNotifications,
  getUnreadNotifications,
  markNotificationAsRead,
  markNotificationsAsRead,
  getPendingOrdersKpi,
  getOutOfStockProductsKpi,
} from "@/features/notificaciones/services/notification.service";

import { DEFAULT_NOTIFICATION_FILTERS } from "@/features/notificaciones/constants/notification-filters";
import type { NotificationFilters as NotificationFiltersValue } from "@/features/notificaciones/types/notification-filters.types";

import type { NotificationItem } from "@/features/notificaciones/types/notification.types";

import { NOTIFICATIONS_UPDATED_EVENT } from "@/features/notificaciones/constants/notifications";

const NOTIFICATIONS_LIMIT = 20;

export default function NotificationsPage() {
  const router = useRouter();

  const [
    notifications,
    setNotifications,
  ] = useState<NotificationItem[]>([]);

  const [
    isLoading,
    setIsLoading,
  ] = useState(true);

  const [
    hasError,
    setHasError,
  ] = useState(false);

  /*
   * Filtros
   */
  const [
    filters,
    setFilters,
  ] = useState<NotificationFiltersValue>(
    DEFAULT_NOTIFICATION_FILTERS,
  );

  /*
   * Pestaña
   */
  const [
    activeTab,
    setActiveTab,
  ] = useState<NotificationTab>("ALL");

  /*
   * Paginación
   */
  const [
    currentPage,
    setCurrentPage,
  ] = useState(1);

  const [
    totalPages,
    setTotalPages,
  ] = useState(0);

  /*
   * Contadores
   */
  const [
    totalNotifications,
    setTotalNotifications,
  ] = useState(0);

  const [
    unreadNotifications,
    setUnreadNotifications,
  ] = useState(0);

  /*
   * IDs seleccionados.
   */
  const [
    selectedNotificationIds,
    setSelectedNotificationIds,
  ] = useState<string[]>([]);

  /*
   * Estado de actualización.
   */
  const [
    isMarkingAsRead,
    setIsMarkingAsRead,
  ] = useState(false);

  /*
   * Modal confirmación.
   */
  const [
    isMarkAllModalOpen,
    setIsMarkAllModalOpen,
  ] = useState(false);

  /*
   * Modal éxito.
   */
  const [
    isUpdatedModalOpen,
    setIsUpdatedModalOpen,
  ] = useState(false);

  /*
   * KPI Pedidos.
   */
  const [
    pendingOrders,
    setPendingOrders,
  ] = useState(0);

  const [
    isPendingOrdersLoading,
    setIsPendingOrdersLoading,
  ] = useState(true);

  const [
    hasPendingOrdersError,
    setHasPendingOrdersError,
  ] = useState(false);

  /*
   * KPI Productos.
   */
  const [
    outOfStockProducts,
    setOutOfStockProducts,
  ] = useState(0);

  const [
    isOutOfStockProductsLoading,
    setIsOutOfStockProductsLoading,
  ] = useState(true);

  const [
    hasOutOfStockProductsError,
    setHasOutOfStockProductsError,
  ] = useState(false);

  /*
   * Contador de todas.
   */
  const loadAllNotificationsCount =
    useCallback(
      async (
        signal?: AbortSignal,
      ) => {
        const response =
          await getNotifications(
            filters,
            signal,
            1,
            1,
          );

        setTotalNotifications(
          response.meta.total,
        );
      },
      [filters],
    );

  /*
   * Contador no leídas.
   */
  const loadUnreadNotificationsCount =
    useCallback(
      async (
        signal?: AbortSignal,
      ) => {
        const response =
          await getUnreadNotifications(
            signal,
            filters,
            1,
            1,
          );

        setUnreadNotifications(
          response.meta.total,
        );
      },
      [filters],
    );

  /*
   * Carga principal.
   */
  const loadNotifications =
    useCallback(
      async (
        signal?: AbortSignal,
      ) => {
        setIsLoading(true);
        setHasError(false);

        try {
          const response =
            activeTab === "UNREAD"
              ? await getUnreadNotifications(
                  signal,
                  filters,
                  currentPage,
                  NOTIFICATIONS_LIMIT,
                )
              : await getNotifications(
                  filters,
                  signal,
                  currentPage,
                  NOTIFICATIONS_LIMIT,
                );

          if (signal?.aborted) {
            return;
          }

          setNotifications(
            response.items,
          );

          setTotalPages(
            response.meta.totalPages,
          );

          if (activeTab === "ALL") {
            setTotalNotifications(
              response.meta.total,
            );
          } else {
            setUnreadNotifications(
              response.meta.total,
            );
          }
        } catch (error) {
          if (
            error instanceof DOMException &&
            error.name === "AbortError"
          ) {
            return;
          }

          setNotifications([]);
          setTotalPages(0);
          setHasError(true);
        } finally {
          if (!signal?.aborted) {
            setIsLoading(false);
          }
        }
      },
      [
        activeTab,
        filters,
        currentPage,
      ],
    );

    /*
    * KPI pedidos.
    */
    const loadPendingOrders = useCallback(async () => {
      setIsPendingOrdersLoading(true);
      setHasPendingOrdersError(false);

      try {
        const response = await getPendingOrdersKpi();

        setPendingOrders(response.count);
      } catch (error) {
        console.error(
          "Error al cargar pedidos pendientes:",
          error,
        );

        setHasPendingOrdersError(true);
      } finally {
        setIsPendingOrdersLoading(false);
      }
    }, []);

    /*
    * KPI productos.
    */
    const loadOutOfStockProducts = useCallback(async () => {
      setIsOutOfStockProductsLoading(true);
      setHasOutOfStockProductsError(false);

      try {
        const response =
          await getOutOfStockProductsKpi();

        setOutOfStockProducts(response.count);
      } catch (error) {
        console.error(
          "Error al cargar productos sin stock:",
          error,
        );

        setHasOutOfStockProductsError(true);
      } finally {
        setIsOutOfStockProductsLoading(false);
      }
    }, []);

  /*
   * Carga tabla.
   */
  useEffect(() => {
    const controller =
      new AbortController();

    void loadNotifications(
      controller.signal,
    );

    return () => {
      controller.abort();
    };
  }, [loadNotifications]);

  /*
   * Contadores.
   */
  useEffect(() => {
    const controller =
      new AbortController();

    const loadCounts =
      async () => {
        try {
          await Promise.all([
            loadAllNotificationsCount(
              controller.signal,
            ),
            loadUnreadNotificationsCount(
              controller.signal,
            ),
          ]);
        } catch (error) {
          if (
            error instanceof DOMException &&
            error.name === "AbortError"
          ) {
            return;
          }
        }
      };

    void loadCounts();

    return () => {
      controller.abort();
    };
  }, [
    loadAllNotificationsCount,
    loadUnreadNotificationsCount,
  ]);

  /*
   * KPI.
   */
  useEffect(() => {
    void loadPendingOrders();
    void loadOutOfStockProducts();
  }, [
    loadPendingOrders,
    loadOutOfStockProducts,
  ]);

  /*
 * Sincronizar cambios realizados desde
 * otros componentes, como el Topbar.
 */
useEffect(() => {
  const handleNotificationsUpdated = async () => {
    setSelectedNotificationIds([]);

    try {
      await Promise.all([
        loadNotifications(),
        loadAllNotificationsCount(),
        loadUnreadNotificationsCount(),
      ]);
    } catch (error) {
      console.error(
        "Error al sincronizar las notificaciones:",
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
  loadNotifications,
  loadAllNotificationsCount,
  loadUnreadNotificationsCount,
]);

  /*
   * Cambio pestaña.
   */
  const handleTabChange = (
    tab: NotificationTab,
  ) => {
    if (tab === activeTab) {
      return;
    }

    setActiveTab(tab);
    setCurrentPage(1);
    setSelectedNotificationIds([]);
  };

  /*
   * Cambio filtros.
   */
  const handleFiltersChange = (
    newFilters: NotificationFiltersValue,
  ) => {
    setFilters(newFilters);
    setCurrentPage(1);
    setSelectedNotificationIds([]);
  };

  /*
   * Limpiar filtros.
   */
  const handleClearFilters = () => {
    setFilters(
      DEFAULT_NOTIFICATION_FILTERS,
    );

    setCurrentPage(1);
    setSelectedNotificationIds([]);
  };

  /*
   * Cambio página.
   */
  const handlePageChange = (
    page: number,
  ) => {
    if (
      page < 1 ||
      page > totalPages ||
      page === currentPage
    ) {
      return;
    }

    setCurrentPage(page);
    setSelectedNotificationIds([]);
  };

  /*
   * Seleccionar una notificación.
   */
  const handleToggleNotification = (
    notificationId: string,
  ) => {
    setSelectedNotificationIds(
      (currentIds) => {
        if (
          currentIds.includes(
            notificationId,
          )
        ) {
          return currentIds.filter(
            (id) =>
              id !== notificationId,
          );
        }

        return [
          ...currentIds,
          notificationId,
        ];
      },
    );
  };

  /*
   * Seleccionar todas las filas visibles.
   */
  const handleToggleSelectAll = () => {
    const visibleIds =
      notifications.map(
        (notification) =>
          notification.id,
      );

    const areAllSelected =
      visibleIds.length > 0 &&
      visibleIds.every(
        (id) =>
          selectedNotificationIds.includes(
            id,
          ),
      );

    if (areAllSelected) {
      setSelectedNotificationIds([]);
      return;
    }

    setSelectedNotificationIds(
      visibleIds,
    );
  };

  /*
   * Solicitar marcar seleccionadas.
   */
  const handleOpenMarkAllModal = () => {
    if (
      selectedNotificationIds.length ===
      0
    ) {
      return;
    }

    setIsMarkAllModalOpen(true);
  };

  /*
   * Cancelar.
   */
  const handleCloseMarkAllModal = () => {
    if (isMarkingAsRead) {
      return;
    }

    setIsMarkAllModalOpen(false);
  };

  /*
   * Cerrar éxito.
   */
  const handleCloseUpdatedModal = () => {
    setIsUpdatedModalOpen(false);
  };

  /*
   * Marcar seleccionadas como leídas.
   *
   * Se reutiliza el endpoint individual
   * existente para no inventar un endpoint
   * de selección múltiple.
   */
  const handleMarkSelectedAsRead = async () => {
  if (
    selectedNotificationIds.length === 0 ||
    isMarkingAsRead
  ) {
    return;
  }

  try {
    setIsMarkingAsRead(true);

    await markNotificationsAsRead(
      selectedNotificationIds,
    );

    setIsMarkAllModalOpen(false);
    setSelectedNotificationIds([]);

    if (currentPage !== 1) {
      setCurrentPage(1);
    } else {
      await loadNotifications();
    }

    await Promise.all([
      loadAllNotificationsCount(),
      loadUnreadNotificationsCount(),
    ]);

    window.dispatchEvent(
      new CustomEvent(NOTIFICATIONS_UPDATED_EVENT),
    );

    setIsUpdatedModalOpen(true);
  } catch (error) {
    console.error(
      "Error al marcar las notificaciones seleccionadas:",
      error,
    );
  } finally {
    setIsMarkingAsRead(false);
  }
};

/*
 * Abrir recurso relacionado con la notificación.
 */
const handleNotificationClick = async (
  notification: NotificationItem,
) => {
  try {
    if (!notification.isRead) {
      await markNotificationAsRead(
        notification.id,
      );

      window.dispatchEvent(
        new CustomEvent(
          NOTIFICATIONS_UPDATED_EVENT,
        ),
      );
    }

    if (
      !notification.referenceId ||
      !notification.referenceType
    ) {
      return;
    }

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
      "Error al abrir la notificación:",
      error,
    );
  }
};

  /*
   * Reintentar.
   */
  const handleRetry = () => {
    void loadNotifications();
  };

  return (
    <main className="w-full">
      {/* Encabezado */}
      <header className="mb-6">
        <h1 className="erp-page-title">
          Panel de notificaciones
        </h1>

        <p className="erp-page-description">
          Revisa y gestiona las
          notificaciones del sistema.
        </p>
      </header>

      {/* KPI */}
      <section
        aria-label="Resumen de notificaciones"
        className="mb-6 grid w-full grid-cols-1 gap-4 sm:grid-cols-2"
      >
        <NotificationKpiCard
          title="Pedidos pendientes"
          value={pendingOrders}
          icon={ShoppingCart}
          isLoading={
            isPendingOrdersLoading
          }
          hasError={
            hasPendingOrdersError
          }
          onRetry={
            loadPendingOrders
          }
          onViewDetails={() =>
            router.push("/pedidos")
          }
          accentColor="blue"
        />

        <NotificationKpiCard
          title="Productos sin stock"
          value={outOfStockProducts}
          icon={PackageX}
          isLoading={
            isOutOfStockProductsLoading
          }
          hasError={
            hasOutOfStockProductsError
          }
          onRetry={
            loadOutOfStockProducts
          }
          onViewDetails={() =>
            router.push("/productos")
          }
          accentColor="red"
        />
      </section>

      {/* Pestañas */}
      <section
        aria-label="Estado de las notificaciones"
        className="mb-5"
      >
        <NotificationTabs
          activeTab={activeTab}
          totalCount={
            totalNotifications
          }
          unreadCount={
            unreadNotifications
          }
          onChange={
            handleTabChange
          }
        />
      </section>

      {/* Filtros */}
      <section
        aria-label="Filtros de notificaciones"
        className="mb-5"
      >
        <NotificationFilters
          filters={filters}
          onChange={
            handleFiltersChange
          }
          onClear={
            handleClearFilters
          }
        />
      </section>

      {/* Loading */}
      {isLoading ? (
        <section
          aria-label="Cargando notificaciones"
          className="overflow-hidden rounded-lg border border-gray-200 bg-white"
        >
          <div className="space-y-4 p-5">
            {Array.from({
              length: 8,
            }).map((_, index) => (
              <div
                key={index}
                className="h-14 animate-pulse rounded-md bg-gray-100"
              />
            ))}
          </div>
        </section>
      ) : hasError ? (
        <NotificationsError
          onRetry={
            handleRetry
          }
          onBack={() =>
            router.back()
          }
          isRetrying={
            isLoading
          }
        />
      ) : (
        <section
          aria-label="Listado de notificaciones"
          className="overflow-hidden rounded-lg border border-gray-200 bg-white"
        >
          {notifications.length === 0 ? (
            <NotificationsEmptyState />
          ) : (
            <>
              <NotificationsTable
                notifications={notifications}
                selectedNotificationIds={
                  selectedNotificationIds
                }
                isMarkingAsRead={isMarkingAsRead}
                onToggleNotification={
                  handleToggleNotification
                }
                onToggleSelectAll={
                  handleToggleSelectAll
                }
                onRequestMarkSelectedAsRead={
                  handleOpenMarkAllModal
                }
                onNotificationClick={
                  handleNotificationClick
                }
              />

              {totalPages > 1 && (
                <div className="flex justify-end border-t border-gray-200 px-4 py-4">
                  <NotificationsPagination
                    currentPage={
                      currentPage
                    }
                    totalPages={
                      totalPages
                    }
                    onPageChange={
                      handlePageChange
                    }
                  />
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Modal confirmación */}
      <MarkAllNotificationsModal
        isOpen={
          isMarkAllModalOpen
        }
        isSubmitting={
          isMarkingAsRead
        }
        selectedCount={
          selectedNotificationIds.length
        }
        onConfirm={
          handleMarkSelectedAsRead
        }
        onCancel={
          handleCloseMarkAllModal
        }
      />

      {/* Modal éxito */}
      <NotificationsUpdatedModal
        isOpen={
          isUpdatedModalOpen
        }
        onAccept={
          handleCloseUpdatedModal
        }
      />
    </main>
  );
}
