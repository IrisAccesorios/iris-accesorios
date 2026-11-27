"use client";

import { ChevronDown } from "lucide-react";

import type {
  NotificationFilters as NotificationFiltersValue,
  NotificationModuleFilter,
  NotificationPriorityFilter,
  NotificationStatusFilter,
} from "@/features/notificaciones/types/notification-filters.types";

interface NotificationFiltersProps {
  filters: NotificationFiltersValue;
  onChange: (filters: NotificationFiltersValue) => void;
  onClear: () => void;
}

export function NotificationFilters({
  filters,
  onChange,
  onClear,
}: NotificationFiltersProps) {
  return (
    <div className="flex w-full flex-col gap-3 lg:flex-row lg:items-center">
      <FilterSelect
        ariaLabel="Filtrar por módulo"
        value={filters.module}
        onChange={(value) => {
          onChange({
            ...filters,
            module: value as NotificationModuleFilter,
          });
        }}
      >
        <option value="ALL">Todos los módulos</option>
        <option value="ORDERS">Pedidos</option>
        <option value="INVENTORY">Inventarios</option>
        <option value="CUSTOMERS">Clientes</option>
      </FilterSelect>

      <FilterSelect
        ariaLabel="Filtrar por prioridad"
        value={filters.priority}
        onChange={(value) => {
          onChange({
            ...filters,
            priority: value as NotificationPriorityFilter,
          });
        }}
      >
        <option value="ALL">Toda prioridad</option>
        <option value="HIGH">Alta</option>
        <option value="MEDIUM">Media</option>
        <option value="LOW">Baja</option>
      </FilterSelect>

      <FilterSelect
        ariaLabel="Filtrar por estado"
        value={filters.status}
        onChange={(value) => {
          onChange({
            ...filters,
            status: value as NotificationStatusFilter,
          });
        }}
      >
        <option value="ALL">Todos los estados</option>
        <option value="NEW">Nuevo</option>
        <option value="IN_REVIEW">En revisión</option>
        <option value="RESOLVED">Resuelto</option>
      </FilterSelect>

      <button
      type="button"
      onClick={onClear}
      className="h-10 w-full rounded-md border border-gray-400 bg-white px-5 text-sm text-gray-600 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 lg:w-auto"
    >
      Limpiar
    </button>
    </div>
  );
}

interface FilterSelectProps {
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}

function FilterSelect({
  ariaLabel,
  value,
  onChange,
  children,
}: FilterSelectProps) {
  return (
    <div className="relative w-full lg:w-[190px]">
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
       className="h-10 w-full appearance-none rounded-md border border-gray-400 bg-white px-3 pr-10 text-sm text-gray-600 outline-none transition focus:border-brand-primary focus:ring-1 focus:ring-brand-primary"
      >
        {children}
      </select>

      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-gray-600"
      />
    </div>
  );
}