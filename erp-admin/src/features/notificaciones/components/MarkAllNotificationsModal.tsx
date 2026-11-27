"use client";

interface MarkAllNotificationsModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  selectedCount: number;
  onConfirm: () => void;
  onCancel: () => void;
}

export function MarkAllNotificationsModal({
  isOpen,
  isSubmitting,
  selectedCount,
  onConfirm,
  onCancel,
}: MarkAllNotificationsModalProps) {
  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
      role="presentation"
      onMouseDown={(event) => {
        if (
          event.target === event.currentTarget &&
          !isSubmitting
        ) {
          onCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mark-all-title"
        aria-describedby="mark-all-description"
        className="w-full max-w-[430px] rounded-xl bg-white px-6 py-7 shadow-xl sm:px-10"
      >
        <h2
          id="mark-all-title"
          className="text-xl font-semibold text-black"
        >
          Marcar todas como leídas
        </h2>

        <p
          id="mark-all-description"
          className="mt-6 text-sm leading-5 text-black"
        >
          ¿Quieres marcar las notificaciones
          seleccionadas como leídas?
        </p>

        <p className="mt-2 text-xs text-gray-500">
          {selectedCount}{" "}
          {selectedCount === 1
            ? "notificación seleccionada"
            : "notificaciones seleccionadas"}
        </p>

        <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className="h-10 w-full rounded-md bg-brand-primary px-5 text-sm font-medium text-white transition hover:bg-brand-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:whitespace-nowrap"
          >
            {isSubmitting
              ? "Marcando..."
              : "Marcar como leídas"}
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="h-10 w-full rounded-md border border-brand-primary bg-white px-7 text-sm font-medium text-brand-primary transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:whitespace-nowrap"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}