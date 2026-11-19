"use client";

import { PackageOpen, Plus } from "lucide-react";
import { useRouter } from "next/navigation";

export function ProductsEmptyState() {
  const router = useRouter();

  return (
    <div
      className="flex min-h-[420px] flex-col items-center justify-center px-6 py-16 text-center"
      role="status"
      aria-live="polite"
    >
      {/* Icono con fondo circular suave */}
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-brand-primary-soft text-brand-primary">
        <PackageOpen className="h-8 w-8" strokeWidth={1.75} aria-hidden="true" />
      </div>

      <h2 className="text-base font-semibold text-brand-primary">
        No hay productos aún.
      </h2>

      <p className="mt-1 max-w-sm text-sm text-brand-text-oscuro/70">
        Agrega tu primer producto para comenzar a gestionar el catálogo.
      </p>

      <button
        type="button"
        onClick={() => router.push("/productos/publicar")}
        className="mt-5 inline-flex items-center gap-2 rounded-md bg-brand-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover focus:outline-none focus:ring-2 focus:ring-brand-primary focus:ring-offset-2"
      >
        <Plus size={16} aria-hidden="true" />
        Agregar producto
      </button>
    </div>
  );
}
