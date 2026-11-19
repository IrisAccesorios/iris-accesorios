import Link from "next/link";

import MovementTable from "@/features/inventario/components/MovementTable";

export default function MovimientosPage() {
  return (
    <div className="min-w-0 space-y-5 sm:space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="erp-page-title">
          Movimiento de inventario
        </h1>

        <Link
          href="/inventario"
          className="inline-flex h-11 w-full items-center justify-center rounded border-2 border-brand-primary px-8 text-base font-medium text-brand-primary transition hover:bg-brand-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 sm:w-36"
        >
          Regresar
        </Link>
      </div>

      <MovementTable />
    </div>
  );
}
