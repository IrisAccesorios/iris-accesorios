"use client";

import Link from "next/link";
import ModuleHeader from "@/components/ui/ModuleHeader";
import { Search } from "lucide-react";
import InventoryTable from "./InventoryTable";
import { useInventory } from "../hooks/useInventory";

export default function InventoryCard() {
 const inventory = useInventory();

const {
  query,
  updateQuery,
} = inventory;

  return (
    <section className="min-w-0 space-y-4 sm:space-y-6">
      {/* Encabezado */}
      <ModuleHeader title="Inventario" description="Consulta las existencias y los movimientos de tus productos." />

      {/* Tarjeta */}
      <div className="min-w-0 overflow-hidden rounded-xl border border-gray-800 bg-white shadow-sm">

        {/* Header de la tarjeta */}
        <div className="flex flex-col gap-4 border-b p-4 sm:p-6 lg:flex-row lg:items-center lg:justify-between">

          <h2 className="text-lg font-semibold text-gray-800">
            Existencias
          </h2>

          <div className="flex w-full min-w-0 flex-col gap-3 sm:flex-row lg:w-auto">

            <Link
              href="/inventario/movimientos"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-brand-primary px-4 py-3 text-center text-sm font-medium leading-5 text-white hover:bg-brand-primary-hover sm:w-auto sm:px-5 sm:text-base"
            >
              Movimiento de inventario
            </Link>

            <div className="relative w-full sm:flex-1 lg:w-auto">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                size={24}
              />

            <input
  type="text"
  placeholder="Buscar inventario..."
  value={query.search ?? ""}
  onChange={(e) =>
    updateQuery({
      search: e.target.value,
    })
  }
  className="w-full rounded-md border border-brand-primary py-3 pl-10 pr-4 text-black outline-none placeholder:text-gray-500 lg:w-72"
/>
            </div>

          </div>
        </div>

        {/* Tabla */}
        <InventoryTable
  inventory={inventory}
/>

      </div>
    </section>
  );
}
