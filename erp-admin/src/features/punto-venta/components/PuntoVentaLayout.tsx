"use client";

import { Trash2, UserRound } from "lucide-react";
import { useState } from "react";
import ModuleHeader from "@/components/ui/ModuleHeader";
import type { PurchaseCategory } from "@/features/categorias/services/categories.service";

import type {
  CartLine,
  PaymentMethod,
  PosCheckoutRequest,
} from "../types/punto-venta.types";
import { CashPaymentModal } from "./CashPaymentModal";

interface PuntoVentaHeaderProps {
  readonly cartCount: number;
}

export function PuntoVentaHeader({
  cartCount: _cartCount,
}: PuntoVentaHeaderProps) {
  return (
    <ModuleHeader title="Punto de venta" description="Registra ventas de productos y servicios." />
  );
}

interface PuntoVentaTabsProps {
  readonly activeTab: "PRODUCTS" | "SERVICES";
  readonly onChange: (tab: "PRODUCTS" | "SERVICES") => void;
}

export function PuntoVentaTabs({
  activeTab,
  onChange,
}: PuntoVentaTabsProps) {
  return (
    <section className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-7">
      <h2 className="text-base font-medium text-[#667085]">
        Estás vendiendo:
      </h2>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChange("PRODUCTS")}
          className={`rounded-xl border-2 px-7 py-2.5 text-sm font-semibold transition-colors ${
            activeTab === "PRODUCTS"
              ? "border-brand-primary bg-white text-brand-primary"
              : "border-transparent bg-transparent text-[#667085] hover:border-[#E4E7EC] hover:text-[#344054]"
          }`}
          aria-pressed={activeTab === "PRODUCTS"}
        >
          Productos
        </button>

        <button
          type="button"
          onClick={() => onChange("SERVICES")}
          className={`rounded-xl border-2 px-7 py-2.5 text-sm font-semibold transition-colors ${
            activeTab === "SERVICES"
              ? "border-brand-primary bg-white text-brand-primary"
              : "border-transparent bg-transparent text-[#667085] hover:border-[#E4E7EC] hover:text-[#344054]"
          }`}
          aria-pressed={activeTab === "SERVICES"}
        >
          Servicios
        </button>
      </div>
    </section>
  );
}

interface PuntoVentaSearchProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly categories: readonly PurchaseCategory[];
  readonly categoryId: string;
  readonly onCategoryChange: (categoryId: string) => void;
}

export function PuntoVentaSearch({
  value,
  onChange,
  categories,
  categoryId,
  onCategoryChange,
}: PuntoVentaSearchProps) {
  const options = [
    { id: "", name: "Todos" },
    ...categories.map(({ id, name }) => ({ id: String(id), name })),
  ];

  return (
    <div>
      <label
        htmlFor="punto-venta-search"
        className="mb-2 block text-sm font-semibold text-[#2F2F2F]"
      >
        Buscar
      </label>

      <input
        id="punto-venta-search"
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Buscar producto por nombre o SKU..."
        className="h-11 w-full rounded-lg border border-[#D0D5DD] bg-white px-4 text-sm outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20"
      />

      {categories.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
            Categorías
          </p>

          <div className="flex gap-2 overflow-x-auto pb-1">
            {options.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onCategoryChange(item.id)}
                className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                  categoryId === item.id
                    ? "bg-brand-primary text-white"
                    : "bg-[#F2F4F7] text-[#475467] hover:bg-[#E4E7EC]"
                }`}
                aria-pressed={categoryId === item.id}
              >
                {item.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface CurrentSaleProps {
  readonly cart: readonly CartLine[];
  readonly checkoutItems: PosCheckoutRequest["items"];
  readonly mobileOpen: boolean;
  readonly onCloseMobile: () => void;
  readonly onQuantityChange: (
    lineId: string,
    quantity: number,
  ) => void;
  readonly onRemove: (lineId: string) => void;
  readonly paymentMethod: PaymentMethod | null;
  readonly onPaymentMethodChange: (
    method: PaymentMethod,
  ) => void;
  readonly checkoutError: string | null;
  readonly checkoutLoading: boolean;
  readonly onCheckout: () => void;
  readonly onCashSaleFinished: () => void;
  readonly discountPercentage: number;
  readonly onDiscountChange: (percentage: number) => void;
  readonly onCancel: () => void;
}

const paymentOptions: readonly {
  readonly value: PaymentMethod;
  readonly label: string;
}[] = [
  {
    value: "CASH",
    label: "Efectivo",
  },
  {
    value: "CARD",
    label: "Tarjeta",
  },
  {
    value: "TRANSFER",
    label: "Transferencia",
  },
];

export function CurrentSale({
  cart,
  checkoutItems,
  mobileOpen,
  onCloseMobile,
  onQuantityChange,
  onRemove,
  paymentMethod,
  onPaymentMethodChange,
  checkoutError,
  checkoutLoading,
  onCheckout,
  onCashSaleFinished,
  discountPercentage,
  onDiscountChange,
  onCancel,
}: CurrentSaleProps) {
  const [cashOpen, setCashOpen] = useState(false);
  const subtotal = cart.reduce(
    (sum, line) => sum + line.subtotal,
    0,
  );
  const discountAmount = subtotal * (discountPercentage / 100);
  const total = Math.max(0, subtotal - discountAmount);
  const taxIncluded = total - total / 1.13;

  const saleIsValid =
    cart.length > 0 && paymentMethod !== null;

  return (
    <aside
      className={[
        "fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-[#EAECF0] bg-white shadow-xl transition-transform",
        "lg:sticky lg:inset-y-auto lg:top-4 lg:z-auto lg:h-[min(720px,calc(100dvh-2rem))] lg:w-[360px] lg:max-w-none lg:self-start lg:translate-x-0 lg:overflow-hidden lg:rounded-2xl lg:border lg:border-[#EAECF0] lg:shadow-none",
        mobileOpen ? "translate-x-0" : "translate-x-full",
      ].join(" ")}
    >
      {cashOpen && (
        <CashPaymentModal
          total={total}
          items={checkoutItems}
          discountPercentage={discountPercentage}
          onClose={() => setCashOpen(false)}
          onFinish={() => {
            setCashOpen(false);
            onCashSaleFinished();
          }}
        />
      )}
      <div className="flex shrink-0 items-center justify-between border-b border-[#EAECF0] px-5 py-5">
        <h2 className="text-xl font-bold text-[#101828]">
          Venta actual
        </h2>

        <div className="flex items-center gap-2">
          <div className="grid h-11 min-w-24 place-items-center rounded-full bg-[#F2F4F7] text-[#344054]" aria-label="Cliente de la venta">
            <UserRound className="size-6" strokeWidth={1.75} />
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-2 text-[#667085] hover:bg-[#F2F4F7] lg:hidden"
            aria-label="Cerrar venta actual"
          >
            ×
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {cart.length === 0 ? (
          <div className="flex min-h-[280px] flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#F2F4F7] text-xl">
              🛒
            </div>

            <p className="font-medium text-[#344054]">
              No hay productos en la venta
            </p>

            <p className="mt-1 text-sm text-[#667085]">
              Agrega productos o servicios para comenzar.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {cart.map((line) => {
              const color = line.attributes.color;
              const size =
                line.attributes.size ??
                line.attributes.talla;

              return (
                <div key={line.id} className="flex items-center gap-3">
                <div className="min-w-0 flex-1 rounded-xl border border-[#EAECF0] bg-[#FCFCFD] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center gap-2">
                        <span
                          className={[
                            "rounded-full px-2 py-0.5 text-[11px] font-medium",
                            line.type === "PRODUCT"
                              ? "bg-brand-primary-soft text-brand-primary"
                              : "bg-orange-100 text-orange-700",
                          ].join(" ")}
                        >
                          {line.type === "PRODUCT"
                            ? "Prod"
                            : "Servicio"}
                        </span>
                        <p className="truncate font-medium text-[#101828]">
                          {line.name}
                        </p>
                      </div>

                      {line.type === "PRODUCT" &&
                        (size || color) && (
                          <div className="mt-1 flex flex-wrap gap-2 text-xs text-[#667085]">
                            {size && (
                              <span>Talla: {size}</span>
                            )}

                            {color && (
                              <span>Color: {color}</span>
                            )}
                          </div>
                        )}

                      {line.type === "SERVICE" &&
                        line.notes && (
                          <p className="mt-1 text-xs text-[#667085]">
                            Nota: {line.notes}
                          </p>
                        )}
                    </div>

                  </div>

                  <div className="mt-3 flex items-center justify-between">
                    {line.type === "PRODUCT" ? (
                      <div className="flex items-center rounded-lg border border-[#D0D5DD]">
                        <button
                          type="button"
                          onClick={() =>
                            onQuantityChange(
                              line.id,
                              Math.max(
                                1,
                                line.quantity - 1,
                              ),
                            )
                          }
                          disabled={line.quantity <= 1}
                          className="h-8 w-8 text-[#344054] disabled:cursor-not-allowed disabled:text-[#D0D5DD]"
                          aria-label="Disminuir cantidad"
                        >
                          −
                        </button>

                        <span className="min-w-8 text-center text-sm font-medium text-[#101828]">
                          {line.quantity}
                        </span>

                        <button
                          type="button"
                          onClick={() =>
                            onQuantityChange(
                              line.id,
                              Math.min(
                                line.stock ?? line.quantity,
                                line.quantity + 1,
                              ),
                            )
                          }
                          disabled={
                            line.stock !== null &&
                            line.quantity >= line.stock
                          }
                          className="h-8 w-8 text-[#344054] disabled:cursor-not-allowed disabled:text-[#D0D5DD]"
                          aria-label="Aumentar cantidad"
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      <span className="text-sm text-[#667085]">
                        Cantidad: {line.quantity}
                      </span>
                    )}

                    <div className="text-right">
                      <p className="text-xs text-[#667085]">
                        ${line.unitPrice.toFixed(2)} c/u
                      </p>

                      <p className="font-semibold text-[#101828]">
                        ${line.subtotal.toFixed(2)}
                      </p>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemove(line.id)}
                  className="grid size-10 shrink-0 place-items-center rounded-lg text-[#C7CBD1] transition-colors hover:bg-red-50 hover:text-[#D92D20]"
                  aria-label={`Eliminar ${line.name}`}
                >
                  <Trash2 className="size-5" />
                </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="max-h-[55dvh] shrink-0 overflow-y-auto overscroll-contain border-t border-[#EAECF0] p-4">
        {cart.length > 0 && (
          <div className="mb-5 border-b border-[#EAECF0] pb-5">
            <label htmlFor="pos-discount" className="mb-2 block text-sm font-medium text-brand-primary">
              Aplicar descuento
            </label>
            <select
              id="pos-discount"
              value={discountPercentage}
              onChange={(event) => onDiscountChange(Number(event.target.value))}
              className="h-11 w-full rounded-lg border border-[#D0D5DD] bg-white px-3 text-sm text-[#344054] outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20"
            >
              <option value={0}>Seleccionar % de descuento</option>
              <option value={10}>10% de descuento</option>
              <option value={15}>15% de descuento</option>
              <option value={20}>20% de descuento</option>
            </select>

            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-4 text-[#667085]">
                <dt>Subtotal</dt>
                <dd className="text-[#344054]">${subtotal.toFixed(2)}</dd>
              </div>
              <div className="flex justify-between gap-4 text-[#667085]">
                <dt>Descuento ({discountPercentage}%)</dt>
                <dd className="text-[#344054]">−${discountAmount.toFixed(2)}</dd>
              </div>
              <div className="flex justify-between gap-4 text-[#667085]">
                <dt>IVA incluido (13%)</dt>
                <dd className="text-[#344054]">${taxIncluded.toFixed(2)}</dd>
              </div>
            </dl>
          </div>
        )}

        <div className="mb-4">
          <p className="mb-2 text-sm font-medium text-[#344054]">
            Método de pago
          </p>

          <div className="grid grid-cols-3 gap-2">
            {paymentOptions.map((option) => {
              const isCash = option.value === "CASH";
              const selected =
                paymentMethod === option.value;

              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={(event) => {
                    if (isCash) {
                      event.currentTarget.focus({ preventScroll: true });
                      setCashOpen(true);
                      return;
                    }
                    onPaymentMethodChange(option.value);
                  }}
                  className={[
                    "min-h-11 rounded-lg border px-2 py-2 text-xs font-medium transition-colors",
                    selected
                      ? "border-brand-primary bg-brand-primary-soft text-brand-primary"
                      : "border-[#D0D5DD] bg-white text-[#475467] hover:border-[#98A2B3]",
                  ].join(" ")}
                  aria-haspopup={isCash ? "dialog" : undefined}
                  aria-pressed={isCash ? undefined : selected}
                  disabled={isCash && checkoutLoading}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {checkoutError && (
          <div role="alert" className="mb-4 rounded-lg bg-[#FEF3F2] p-3 text-xs text-[#B42318]">
            {checkoutError}
          </div>
        )}

        <div className="mb-4 flex items-center justify-between">
          <span className="font-semibold text-[#344054]">
            Total
          </span>

          <span className="text-xl font-bold text-brand-primary">
            ${total.toFixed(2)}
          </span>
        </div>

        <button
          type="button"
          disabled={!saleIsValid || checkoutLoading}
          onClick={onCheckout}
          className="h-11 w-full rounded-lg bg-brand-primary text-sm font-semibold text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:bg-[#D0D5DD]"
        >
          {checkoutLoading ? "Procesando venta..." : `Cobrar $${total.toFixed(2)}`}
        </button>

        <button
          type="button"
          onClick={onCancel}
          disabled={cart.length === 0 || checkoutLoading}
          className="mt-3 h-11 w-full rounded-lg border border-red-300 bg-white text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Cancelar
        </button>
      </div>
    </aside>
  );
}
