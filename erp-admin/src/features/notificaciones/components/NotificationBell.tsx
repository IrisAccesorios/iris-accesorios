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
      className="relative"
    >
      <Bell
        size={22}
        className="text-gray-600"
        aria-hidden="true"
      />

      {count > 0 && (
        <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-yellow-400 px-1 text-[10px] font-semibold text-black">
          {count}
        </span>
      )}
    </button>
  );
}