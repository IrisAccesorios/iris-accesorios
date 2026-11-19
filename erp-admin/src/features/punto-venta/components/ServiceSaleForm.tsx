"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { ServiceManagerModal } from "./ServiceManagerModal";
import type {
  CartLine,
  PuntoVentaService,
} from "../types/punto-venta.types";

interface ServiceSaleFormProps {
  readonly services: readonly PuntoVentaService[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRetry: () => void;
  readonly onServicesChanged: () => Promise<void>;
  readonly onAddToCart: (line: CartLine) => void;
}

export function ServiceSaleForm({
  services,
  loading,
  error,
  onRetry,
  onServicesChanged,
  onAddToCart,
}: ServiceSaleFormProps) {
  const [selectedServiceId, setSelectedServiceId] =
    useState("");

  const [price, setPrice] = useState("");

  const [notes, setNotes] = useState("");
  const [managerOpen, setManagerOpen] = useState(false);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const selectorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectorOpen) return;

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!selectorRef.current?.contains(event.target as Node)) {
        setSelectorOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectorOpen(false);
    };

    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [selectorOpen]);

  const selectedService = useMemo(
    () =>
      services.find(
        (service) => service.id === selectedServiceId,
      ) ?? null,
    [services, selectedServiceId],
  );

  const numericPrice = Number(price);

  const canAdd =
    selectedService !== null &&
    price.trim() !== "" &&
    Number.isFinite(numericPrice) &&
    numericPrice > 0;

  const handleServiceChange = (serviceId: string) => {
    setSelectedServiceId(serviceId);
    setPrice("");
    setSelectorOpen(false);
  };

  const handlePriceChange = (value: string) => {
    if (/^\d*([.,]\d{0,2})?$/.test(value)) {
      setPrice(value.replace(",", "."));
    }
  };

  const handleAddToCart = () => {
    if (!canAdd || !selectedService) {
      return;
    }

    const normalizedPrice = Number(
      numericPrice.toFixed(2),
    );

    const line: CartLine = {
      id: `service-${selectedService.id}-${Date.now()}`,
      itemId: selectedService.id,
      variantId: null,
      type: "SERVICE",
      name: selectedService.title,
      quantity: 1,
      unitPrice: normalizedPrice,
      subtotal: normalizedPrice,
      stock: null,
      attributes: {},
      ...(notes.trim()
        ? { notes: notes.trim() }
        : {}),
    };

    onAddToCart(line);

    setSelectedServiceId("");
    setPrice("");
    setNotes("");
  };

  if (loading) {
    return (
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-5">
        <div className="animate-pulse space-y-4">
          <div className="h-5 w-40 rounded bg-[#E4E7EC]" />
          <div className="h-11 rounded-lg bg-[#F2F4F7]" />
          <div className="h-11 rounded-lg bg-[#F2F4F7]" />
          <div className="h-24 rounded-lg bg-[#F2F4F7]" />
          <div className="h-11 rounded-lg bg-[#E4E7EC]" />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-5">
        <p className="font-semibold text-[#B42318]">
          No fue posible cargar los servicios.
        </p>

        <p className="mt-1 text-sm text-[#667085]">
          Verifica la conexión e intenta nuevamente.
        </p>

        <button
          type="button"
          onClick={onRetry}
          className="mt-4 rounded-lg bg-brand-primary px-4 py-2 text-sm font-semibold text-white hover:bg-brand-primary-hover"
        >
          Reintentar
        </button>
      </section>
    );
  }

  return (
    <section className="min-w-0 rounded-xl border border-[#E4E7EC] bg-white p-5">
      <div className="mb-5">
        <h2 className="text-base font-semibold text-[#344054]">
          Agregar servicio
        </h2>

        <p className="mt-1 text-sm text-[#667085]">
          Selecciona un servicio e indica el precio de la venta.
        </p>
      </div>

      <div className="space-y-4">
        <div ref={selectorRef} className="relative min-w-0 max-w-full">
          <label
            id="service-selector-label"
            className="mb-1 block text-sm font-medium text-gray-700"
          >
            Servicio <span className="text-red-500">*</span>
          </label>
          <button
            type="button"
            aria-labelledby="service-selector-label"
            aria-haspopup="listbox"
            aria-expanded={selectorOpen}
            onClick={() => setSelectorOpen((open) => !open)}
            className="flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-gray-300 bg-white px-3 text-left text-sm text-gray-700 outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20"
          >
            <span className="min-w-0 flex-1 truncate">
              {selectedService?.title ??
                (services.length === 0
                  ? "No hay servicios; crea el primero"
                  : "Selecciona un servicio")}
            </span>
            <ChevronDown
              size={16}
              className={`shrink-0 text-gray-400 transition-transform ${selectorOpen ? "rotate-180" : ""}`}
            />
          </button>

          {selectorOpen && services.length > 0 && (
            <div
              role="listbox"
              aria-labelledby="service-selector-label"
              className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 w-full min-w-0 overflow-y-auto overflow-x-hidden rounded-lg border border-[#D0D5DD] bg-white p-1 shadow-lg"
            >
              {services.map((service) => {
                const selected = service.id === selectedServiceId;
                return (
                  <button
                    key={service.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => handleServiceChange(service.id)}
                    className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-brand-primary/10 ${
                      selected ? "bg-brand-primary/10 text-brand-primary" : "text-[#344054]"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">{service.title}</span>
                    {selected && <Check size={16} className="shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setManagerOpen(true)}
          className="-mt-2 inline-flex text-sm font-semibold text-brand-primary hover:underline"
        >
          + Crear o administrar servicios
        </button>

        {selectedService?.description && (
          <p className="rounded-lg bg-[#F9FAFB] p-3 text-sm text-[#667085]">
            {selectedService.description}
          </p>
        )}

        <div>
          <label
            htmlFor="service-price"
            className="mb-1 block text-sm font-medium text-gray-700"
          >
            Precio
            <span className="text-red-500"> *</span>
          </label>

          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[#667085]">
              $
            </span>

            <input
              id="service-price"
              type="text"
              inputMode="decimal"
              value={price}
              onChange={(event) =>
                handlePriceChange(event.target.value)
              }
              placeholder="0.00"
              className="h-10 w-full rounded-lg border border-[#D0D5DD] bg-white pl-8 pr-3 text-sm text-[#344054] outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="service-notes"
            className="mb-1 block text-sm font-medium text-gray-700"
          >
            Notas
          </label>

          <textarea
            id="service-notes"
            value={notes}
            onChange={(event) =>
              setNotes(event.target.value)
            }
            rows={4}
            placeholder="Agrega una nota opcional..."
            className="w-full resize-none rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#344054] outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20"
          />
        </div>

        <button
          type="button"
          onClick={handleAddToCart}
          disabled={!canAdd}
          className="h-11 w-full rounded-lg bg-brand-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:bg-[#D0D5DD] disabled:text-[#98A2B3]"
        >
          Agregar a la venta
        </button>
      </div>

      <ServiceManagerModal
        open={managerOpen}
        services={services}
        onClose={() => setManagerOpen(false)}
        onChanged={onServicesChanged}
      />
    </section>
  );
}

