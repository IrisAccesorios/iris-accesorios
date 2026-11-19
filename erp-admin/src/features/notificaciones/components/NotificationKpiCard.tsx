import type { LucideIcon } from "lucide-react";

interface NotificationKpiCardProps {
  title: string;
  value: number;
  icon: LucideIcon;
  isLoading: boolean;
  hasError: boolean;
  onRetry: () => void;
  onViewDetails: () => void;
  accentColor?: "blue" | "red";
}

export function NotificationKpiCard({
  title,
  value,
  icon: Icon,
  isLoading,
  hasError,
  onRetry,
  onViewDetails,
  accentColor = "blue",
}: NotificationKpiCardProps) {
  return (
    <article className="w-full overflow-hidden rounded-lg border border-gray-300 bg-white">
      <div
        className={`h-1.5 ${
            accentColor === "red"
            ? "bg-[#E45C64]"
            : "bg-[#1C21D1]"
        }`}
        />

      <div className="flex min-h-[120px] items-center gap-4 p-5">
        <div className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-[#F4F4F4]">
          <Icon
            aria-hidden="true"
            className="size-6 text-black"
            strokeWidth={1.7}
          />
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[#222222]">
            {title}
          </p>

          {isLoading ? (
            <div
              aria-label={`Cargando ${title}`}
              className="mt-2 h-9 w-14 animate-pulse rounded bg-gray-200"
            />
          ) : hasError ? (
            <div className="mt-2">
              <p className="text-sm text-red-600">
                No disponible
              </p>

              <button
                type="button"
                onClick={onRetry}
                className="mt-1 text-xs font-medium text-[#1C21D1] hover:underline"
              >
                Reintentar
              </button>
            </div>
          ) : (
            <p className="mt-1 text-3xl font-semibold text-black">
              {value}
            </p>
          )}
        </div>

        {!isLoading && !hasError && (
          <button
            type="button"
            onClick={onViewDetails}
            className="self-end whitespace-nowrap text-xs font-semibold text-black transition hover:text-[#1C21D1] hover:underline"
          >
            Ver detalles &gt;
          </button>
        )}
      </div>
    </article>
  );
}