import { Bell } from "lucide-react";

interface NotificationBellProps {
  count?: number;
  onClick?: () => void;
}

export default function NotificationBell({
  count = 0,
  onClick,
}: NotificationBellProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={
        count > 0
          ? `Notificaciones, ${count} sin leer`
          : "Notificaciones"
      }
      className="relative grid size-10 shrink-0 place-items-center rounded-full text-brand-text-oscuro transition-colors hover:bg-brand-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
    >
      <Bell
        size={22}
        aria-hidden="true"
      />

      {count > 0 && (
        <span className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-background px-1 text-[10px] font-semibold text-brand-primary">
          {count}
        </span>
      )}
    </button>
  );
}
