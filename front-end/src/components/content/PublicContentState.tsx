import type { ReactNode } from "react";

type ContentStatus = "ready" | "loading" | "empty" | "error";

type PublicContentStateProps = {
  status?: ContentStatus;
  children: ReactNode;
  emptyMessage?: string;
  errorMessage?: string;
  onRetry?: () => void;
};

export default function PublicContentState({
  status = "ready",
  children,
  emptyMessage = "No hay contenido disponible en este momento.",
  errorMessage = "No fue posible cargar el contenido. Intenta nuevamente más tarde.",
  onRetry,
}: PublicContentStateProps) {
  if (status === "loading") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="mx-auto w-full max-w-[1120px] px-4 py-16 text-center sm:px-6 lg:px-8"
      >
        <p className="text-sm text-brand-text-muted">
          Cargando contenido...
        </p>
      </div>
    );
  }

  if (status === "empty") {
    return (
      <div
        role="status"
        className="mx-auto w-full max-w-[1120px] px-4 py-16 text-center sm:px-6 lg:px-8"
      >
        <h1 className="text-xl font-medium text-brand-text-oscuro sm:text-2xl">
          Contenido no disponible
        </h1>

        <p className="mt-3 text-sm leading-6 text-brand-text-muted">
          {emptyMessage}
        </p>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div
        role="alert"
        className="mx-auto w-full max-w-[1120px] px-4 py-16 text-center sm:px-6 lg:px-8"
      >
        <h1 className="text-xl font-medium text-brand-text-oscuro sm:text-2xl">
          No pudimos mostrar esta información
        </h1>

        <p className="mt-3 text-sm leading-6 text-brand-text-muted">
          {errorMessage}
        </p>

        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="mt-6 inline-flex h-10 items-center justify-center rounded bg-brand-primary px-5 text-sm font-semibold text-brand-text-claro transition hover:bg-brand-primary-hover"
          >
            Reintentar
          </button>
        ) : null}
      </div>
    );
  }

  return <>{children}</>;
}