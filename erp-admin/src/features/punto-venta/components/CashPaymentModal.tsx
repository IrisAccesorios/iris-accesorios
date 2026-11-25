"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { checkoutPuntoVenta, PuntoVentaRequestError } from "../services/punto-venta.service";
import type { PosCheckoutRequest, PosCheckoutResult } from "../types/punto-venta.types";

interface CashPaymentModalProps {
  readonly total: number;
  readonly items: PosCheckoutRequest["items"];
  readonly discountPercentage: number;
  readonly onClose: () => void;
  readonly onFinish: () => void;
}

interface CashAttempt {
  readonly idempotencyKey: string;
  readonly request: PosCheckoutRequest;
  readonly totalText: string;
}

type CashCheckoutState =
  | { phase: "editing"; error?: string }
  | { phase: "sending"; attempt: CashAttempt }
  | { phase: "uncertain"; attempt: CashAttempt; error: string }
  | { phase: "completed"; attempt: CashAttempt; receipt: PosCheckoutResult & { amountReceived: number } };

function isUncertainCheckoutError(error: unknown, retrying: boolean): boolean {
  if (!(error instanceof PuntoVentaRequestError)) return true;

  if (error.status === 409) {
    return error.code !== "INSUFFICIENT_STOCK" && error.code !== "CONFLICT";
  }

  // Auth and validation can reject a retry before the server checks the original key.
  if (retrying && [400, 401, 403].includes(error.status)) return true;
  return ![400, 401, 403, 404, 422].includes(error.status);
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

export function CashPaymentModal({ total, items, discountPercentage, onClose, onFinish }: CashPaymentModalProps) {
  const id = useId();
  const formId = `${id}-form`;
  const errorId = `${id}-error`;
  const [cashReceived, setCashReceived] = useState("");
  const [checkout, setCheckout] = useState<CashCheckoutState>({ phase: "editing" });
  const checkoutRef = useRef<CashCheckoutState>(checkout);
  const finishRef = useRef<HTMLButtonElement>(null);
  const sending = checkout.phase === "sending";
  const editing = checkout.phase === "editing";
  const completed = checkout.phase === "completed";
  const totalText = checkout.phase === "editing" ? total.toFixed(2) : checkout.attempt.totalText;
  const checkoutError = checkout.phase === "editing" || checkout.phase === "uncertain" ? checkout.error : undefined;

  const totalCents = parseCents(totalText);
  const receivedCents = parseCents(cashReceived);
  let error = "";
  if (cashReceived.trim() && receivedCents === null) {
    error = "Ingresa un monto válido igual o mayor a cero, con hasta dos decimales.";
  } else if (receivedCents !== null && totalCents !== null && receivedCents < totalCents) {
    error = `El monto recibido debe ser igual o mayor al total de la venta ($${totalText}).`;
  } else if (receivedCents === 0) {
    error = "El efectivo recibido debe ser de al menos $0.01.";
  }

  const changeCents = items.length > 0 && receivedCents !== null && totalCents !== null && !error
    ? receivedCents - totalCents
    : null;

  useEffect(() => {
    const scrollRoot = document.documentElement;
    const previousOverflow = scrollRoot.style.overflow;
    scrollRoot.style.overflow = "hidden";
    return () => { scrollRoot.style.overflow = previousOverflow; };
  }, []);

  useEffect(() => {
    if (completed) finishRef.current?.focus();
  }, [completed]);

  function transition(next: CashCheckoutState) {
    checkoutRef.current = next;
    setCheckout(next);
  }

  function updateCashReceived(value: string) {
    const current = checkoutRef.current;
    if (current.phase !== "editing") return;
    setCashReceived(value);
    if (current.error) transition({ phase: "editing" });
  }

  function closeCashPayment() {
    if (checkoutRef.current.phase === "editing") onClose();
  }

  async function submitCashPayment() {
    const current = checkoutRef.current;
    if (current.phase === "sending" || current.phase === "completed") return;
    const retrying = current.phase === "uncertain";
    let attempt: CashAttempt;
    if (retrying) {
      attempt = current.attempt;
    } else {
      if (changeCents === null || receivedCents === null) return;
      attempt = {
        idempotencyKey: crypto.randomUUID(),
        totalText,
        request: {
          paymentMethod: "CASH",
          amountReceived: receivedCents / 100,
          ...(discountPercentage > 0 ? { discountPercentage } : {}),
          items,
        },
      };
    }

    transition({ phase: "sending", attempt });
    try {
      const receipt = await checkoutPuntoVenta(attempt.request, {
        idempotencyKey: attempt.idempotencyKey,
        signal: AbortSignal.timeout(15000),
      });
      if (receipt.amountReceived === null) throw new Error("El servidor no confirmó el efectivo recibido.");
      transition({ phase: "completed", attempt, receipt: { ...receipt, amountReceived: receipt.amountReceived } });
    } catch (requestError) {
      if (isUncertainCheckoutError(requestError, retrying)) {
        const detail = requestError instanceof PuntoVentaRequestError && requestError.code !== "INTERNAL_SERVER_ERROR"
          ? `${requestError.message} `
          : "";
        transition({
          phase: "uncertain",
          attempt,
          error: `${detail}No se pudo confirmar el resultado. Reintenta el mismo cobro.`,
        });
      } else {
        transition({ phase: "editing", error: requestError instanceof Error ? requestError.message : "Revisa los datos e intenta nuevamente." });
      }
    }
  }

  if (checkout.phase === "completed") {
    const { receipt, attempt } = checkout;
    const definitiveTotal = receipt.totalAmount.toFixed(2);
    return createPortal(
      <Modal
        isOpen
        title="Venta registrada"
        titleIcon={
          <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-brand-background/60 text-brand-primary sm:size-16">
            <Check className="size-7 sm:size-8" strokeWidth={2.5} />
          </span>
        }
        size="sm"
        dismissible={false}
        onClose={closeCashPayment}
        footer={(
          <button
            ref={finishRef}
            type="button"
            onClick={onFinish}
            className="min-h-12 w-full rounded-lg bg-brand-primary px-4 py-3 text-sm font-semibold text-white hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
          >
            Finalizar / Nueva venta
          </button>
        )}
      >
        <p className="sr-only">Venta {receipt.saleNumber || receipt.id}</p>
        <dl className="text-sm text-[#344054]">
          <div className="flex items-baseline justify-between gap-3 border-b border-gray-100 py-3">
            <dt className="font-medium">Total de la venta</dt>
            <dd className="min-w-0 text-right text-base font-semibold text-brand-text-oscuro tabular-nums wrap-anywhere">${definitiveTotal}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-3">
            <dt className="font-medium">Efectivo recibido</dt>
            <dd className="min-w-0 text-right text-base font-semibold text-brand-text-oscuro tabular-nums wrap-anywhere">${receipt.amountReceived.toFixed(2)}</dd>
          </div>
          <div className="mt-3 rounded-xl bg-brand-background/60 px-4 py-4 text-center">
            <dt className="text-xs font-medium">Cambio a entregar</dt>
            <dd className="mt-1 text-3xl leading-tight font-bold text-brand-primary tabular-nums wrap-anywhere sm:text-4xl">${receipt.change.toFixed(2)}</dd>
          </div>
        </dl>
        {attempt.totalText !== definitiveTotal && (
          <p className="mt-4 text-sm text-[#475467]">
            El total cambió de ${attempt.totalText} a ${definitiveTotal} al registrar la venta.
          </p>
        )}
      </Modal>,
      document.body,
    );
  }

  return createPortal(
    <Modal
      isOpen
      title="Cobro en efectivo"
      size="md"
      onClose={closeCashPayment}
      dismissible={editing}
      footer={
        <>
          {editing && (
            <button
              type="button"
              onClick={closeCashPayment}
              className="min-h-11 flex-1 rounded-lg border border-[#D0D5DD] px-4 text-sm font-semibold text-[#344054] hover:bg-[#F9FAFB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
            >
              Cancelar
            </button>
          )}
          <button
            type="submit"
            form={formId}
            disabled={sending || (editing && changeCents === null)}
            className="min-h-11 flex-1 rounded-lg bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed disabled:bg-[#D0D5DD]"
          >
            {sending ? "Registrando venta…" : checkoutError ? "Reintentar" : "Cobrar"}
          </button>
        </>
      }
    >
      <form
        id={formId}
        aria-busy={sending}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submitCashPayment();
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
              disabled={!editing}
              onChange={(event) => updateCashReceived(event.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="h-11 min-w-24 flex-1 rounded-lg border border-[#D0D5DD] px-3 text-sm text-[#344054] outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 aria-invalid:border-[#B42318]"
            />
            <button
              type="button"
              onClick={() => updateCashReceived(totalText)}
              disabled={!editing || items.length === 0 || totalCents === null}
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
        {checkoutError && (
          <div role="alert" className="rounded-lg bg-[#FEF3F2] p-3 text-sm text-[#B42318]">
            <p className="font-semibold">No se pudo registrar la venta</p>
            <p>{checkoutError}</p>
          </div>
        )}
      </form>
    </Modal>,
    document.body,
  );
}
