export type NotificationTab = "ALL" | "UNREAD";

interface NotificationTabsProps {
  activeTab: NotificationTab;
  totalCount: number;
  unreadCount: number;
  onChange: (tab: NotificationTab) => void;
}

export function NotificationTabs({
  activeTab,
  totalCount,
  unreadCount,
  onChange,
}: NotificationTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Estado de las notificaciones"
      className="grid w-full grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-8"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "ALL"}
        tabIndex={activeTab === "ALL" ? 0 : -1}
        onClick={() => onChange("ALL")}
        className={`flex min-w-0 items-center justify-center gap-2 rounded-md px-2 py-2 text-center text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 sm:justify-start sm:px-0 sm:text-sm ${
          activeTab === "ALL"
            ? "text-brand-primary"
            : "text-gray-700 hover:text-brand-primary"
        }`}
      >
        <span className="min-w-0">
          Todas las notificaciones
        </span>

        <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">
          {totalCount}
        </span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "UNREAD"}
        tabIndex={activeTab === "UNREAD" ? 0 : -1}
        onClick={() => onChange("UNREAD")}
        className={`flex min-w-0 items-center justify-center gap-2 rounded-md px-2 py-2 text-center text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 sm:justify-start sm:px-0 sm:text-sm ${
          activeTab === "UNREAD"
            ? "text-brand-primary"
            : "text-gray-700 hover:text-brand-primary"
        }`}
      >
        <span className="min-w-0">
          Notificaciones no leídas
        </span>

        <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">
          {unreadCount}
        </span>
      </button>
    </div>
  );
}