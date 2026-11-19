"use client";

import { useEffect } from "react";

interface ContentErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ContentError({ error, reset }: ContentErrorProps) {
  useEffect(() => {
    console.error("No fue posible cargar Gestión de Contenido", error);
  }, [error]);

  return (
    <main className="mx-auto grid min-h-[55vh] w-full max-w-6xl place-items-center px-4">
      <section role="alert" className="max-w-lg text-center">
        <h1 className="text-2xl font-semibold text-brand-text-oscuro">
          No pudimos cargar el contenido
        </h1>
        <p className="mt-3 text-[#5B6270]">
          Ocurrió un problema temporal. Puedes volver a intentar sin salir del módulo.
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 h-11 rounded bg-brand-primary px-6 font-semibold text-white transition-colors hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
        >
          Reintentar
        </button>
      </section>
    </main>
  );
}
