"use client";

interface NotificationsUpdatedModalProps {
  isOpen: boolean;
  onAccept: () => void;
}

export function NotificationsUpdatedModal({
  isOpen,
  onAccept,
}: NotificationsUpdatedModalProps) {
  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notifications-updated-title"
        aria-describedby="notifications-updated-description"
        className="w-full max-w-[390px] rounded-xl bg-white px-10 py-7 shadow-xl"
      >
        <h2
          id="notifications-updated-title"
          className="text-xl font-semibold text-black"
        >
          ¡Notificaciones actualizadas!
        </h2>

        <p
          id="notifications-updated-description"
          className="mt-6 text-sm leading-5 text-black"
        >
          Las notificaciones seleccionadas han sido
          marcadas como leídas.
        </p>

        <div className="mt-7 flex justify-center">
          <button
            type="button"
            onClick={onAccept}
            className="h-10 min-w-[104px] whitespace-nowrap rounded-md bg-brand-primary px-6 text-sm font-medium text-white transition hover:bg-brand-primary-hover"
          >
            Aceptar
          </button>
        </div>
      </div>
    </div>
  );
}