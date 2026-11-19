"use client";

import { TriangleAlert, X } from "lucide-react";
import { useEffect, useRef } from "react";

type DeletePurchaseConfirmModalProps = {
  open: boolean;
  reference: string;
  returnFocusTo: HTMLElement | null;
  onCancel: () => void;
  onConfirm: () => void;
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export function DeletePurchaseConfirmModal({
  open,
  reference,
  returnFocusTo,
  onCancel,
  onConfirm,
}: DeletePurchaseConfirmModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;

      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (returnFocusTo?.isConnected) returnFocusTo.focus();
    };
  }, [open, onCancel, returnFocusTo]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-purchase-title"
        aria-describedby="delete-purchase-reference"
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-4 text-center shadow-xl sm:p-6"
      >
        <div className="mb-5 flex items-center justify-between gap-3 text-left">
          <p className="text-lg font-bold text-gray-900">Confirmar eliminación</p>
          <button type="button" onClick={onCancel} aria-label="Cerrar confirmación" className="rounded-full p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
            <X size={22} aria-hidden="true" />
          </button>
        </div>
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-600 ring-8 ring-red-50/50">
          <TriangleAlert aria-hidden="true" size={32} strokeWidth={1.8} />
        </div>
        <h2
          id="delete-purchase-title"
          className="mt-5 text-xl font-semibold text-brand-text-oscuro"
        >
          Eliminar compra
        </h2>
        <p id="delete-purchase-reference" className="mt-2 text-sm leading-relaxed text-slate-500">
          ¿Estás seguro de que deseas eliminar la compra <span className="font-semibold text-slate-700">{reference}</span>?
        </p>
        <div className="mt-6 grid grid-cols-2 gap-3 pb-2">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
            className="min-h-11 rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-600 transition-all duration-200 hover:-translate-y-0.5 hover:bg-red-50 active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-11 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-red-700 hover:shadow-md active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none"
          >
            Eliminar
          </button>
        </div>
      </div>
    </div>
  );
}
