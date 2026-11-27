import { TriangleAlert } from "lucide-react";

interface NotificationsErrorProps {
  onRetry: () => void;
  onBack: () => void;
  isRetrying?: boolean;
}

export function NotificationsError({
  onRetry,
  onBack,
  isRetrying = false,
}: NotificationsErrorProps) {
  return (
    <div
      role="alert"
      className="flex min-h-[340px] flex-col items-center justify-center px-4 py-10 text-center"
    >
      <TriangleAlert
        aria-hidden="true"
        className="mb-7 size-16 text-red-500"
        strokeWidth={1.8}
      />

      <h2 className="text-lg font-semibold text-[#111111]">
        No se pudieron cargar las notificaciones
      </h2>

      <p className="mt-7 text-sm text-[#666666]">
        Ocurrió un problema al obtener la información.
        Intenta nuevamente.
      </p>

      <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
        <button
          type="button"
          onClick={onRetry}
          disabled={isRetrying}
          className="rounded bg-brand-primary px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isRetrying ? "Reintentando..." : "↻ Reintentar"}
        </button>

        <button
          type="button"
          onClick={onBack}
          className="rounded border border-brand-primary bg-white px-5 py-2 text-sm font-medium text-black transition hover:bg-gray-50"
        >
          Volver
        </button>
      </div>
    </div>
  );
}