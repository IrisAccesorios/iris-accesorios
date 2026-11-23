"use client";

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "@/components/ui/Modal";

interface CashPaymentModalProps {
  readonly total: number;
  readonly hasItems: boolean;
  readonly onClose: () => void;
}

function parseCents(amount: string): number | null {
  const value = amount.trim();
  if (!/^(?:\d+(?:[.,]\d{0,2})?|[.,]\d{1,2})$/.test(value)) return null;

  const [dollars, fraction = ""] = value.split(/[.,]/);
  const cents = Number(`${dollars}${fraction.padEnd(2, "0")}`);
  return Number.isSafeInteger(cents) ? cents : null;
}

function formatCents(cents: number): string {
  const dollars = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, "0");
  return `$${dollars}.${fraction}`;
}

export function CashPaymentModal({ total, hasItems, onClose }: CashPaymentModalProps) {
  const id = useId();
  const formId = `${id}-form`;
  const errorId = `${id}-error`;
  const [cashReceived, setCashReceived] = useState("");
  const [showUnavailable, setShowUnavailable] = useState(false);

  const totalText = total.toFixed(2);
  const totalCents = parseCents(totalText);
  const receivedCents = parseCents(cashReceived);
  let error = "";
  if (cashReceived.trim() && receivedCents === null) {
    error = "Ingresa un monto válido igual o mayor a cero, con hasta dos decimales.";
  } else if (receivedCents !== null && totalCents !== null && receivedCents < totalCents) {
    error = `El monto recibido debe ser igual o mayor al total de la venta ($${totalText}).`;
  }

  const changeCents = hasItems && receivedCents !== null && totalCents !== null && !error
    ? receivedCents - totalCents
    : null;

  useEffect(() => {
    const scrollRoot = document.documentElement;
    const previousOverflow = scrollRoot.style.overflow;
    scrollRoot.style.overflow = "hidden";
    return () => { scrollRoot.style.overflow = previousOverflow; };
  }, []);

  function updateCashReceived(value: string) {
    setCashReceived(value);
    setShowUnavailable(false);
  }

  return createPortal(
    <Modal
      isOpen
      title="Cobro en efectivo"
      size="md"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 flex-1 rounded-lg border border-[#D0D5DD] px-4 text-sm font-semibold text-[#344054] hover:bg-[#F9FAFB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form={formId}
            disabled={changeCents === null}
            className="min-h-11 flex-1 rounded-lg bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed disabled:bg-[#D0D5DD]"
          >
            Cobrar
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (changeCents !== null) setShowUnavailable(true);
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-semibold text-[#344054]">Total vigente</span>
          <span className="text-xl font-bold text-brand-primary">${totalText}</span>
        </div>
        <div>
          <label htmlFor={id} className="mb-2 block text-sm font-medium text-[#344054]">
            Efectivo recibido
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id={id}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={cashReceived}
              onChange={(event) => updateCashReceived(event.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="h-11 min-w-24 flex-1 rounded-lg border border-[#D0D5DD] px-3 text-sm text-[#344054] outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 aria-invalid:border-[#B42318]"
            />
            <button
              type="button"
              onClick={() => updateCashReceived(totalText)}
              disabled={!hasItems || totalCents === null}
              className="min-h-11 rounded-lg border border-[#D0D5DD] px-3 text-sm font-semibold text-brand-primary hover:bg-brand-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              Pago exacto
            </button>
          </div>
          <p id={errorId} aria-live="polite" className="text-sm text-[#B42318] empty:hidden [&:not(:empty)]:mt-2">
            {error}
          </p>
        </div>
        <output className="flex items-center justify-between gap-3 rounded-lg bg-[#F2F4F7] px-3 py-3 text-[#344054]">
          <span className="text-sm font-semibold">Cambio a devolver</span>
          <span className="text-lg font-bold">{changeCents === null ? "—" : formatCents(changeCents)}</span>
        </output>
        {showUnavailable && changeCents !== null && (
          <p role="status" className="text-sm text-[#475467]">
            El registro de cobros en efectivo aún no está disponible.
          </p>
        )}
      </form>
    </Modal>,
    document.body,
  );
}
