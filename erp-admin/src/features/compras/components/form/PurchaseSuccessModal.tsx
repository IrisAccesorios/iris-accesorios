"use client";

import { Check, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type PurchaseSuccessModalProps = {
  open: boolean;
  purchaseNumber: string;
  onAccept: () => void;
  onClose?: () => void;
  title?: string;
  description?: string;
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function PurchaseSuccessModal({
  open,
  purchaseNumber,
  onAccept,
  onClose = onAccept,
  title = "¡Compra registrada correctamente!",
  description,
}: PurchaseSuccessModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const acceptButtonRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 640px)");
    const updateMode = () => setIsDesktop(media.matches);
    updateMode();
    media.addEventListener("change", updateMode);
    return () => media.removeEventListener("change", updateMode);
  }, []);

  useEffect(() => {
    if (!open) return;

    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    if (isDesktop) document.body.style.overflow = "hidden";
    acceptButtonRef.current?.focus();
    if (!isDesktop) {
      dialogRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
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
      openerRef.current?.focus();
    };
  }, [isDesktop, open, onClose]);

  if (!open) return null;

  const panel = (
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="purchase-success-title"
        className={`relative overflow-y-auto rounded-xl border border-green-200 bg-white px-5 py-7 text-center ${isDesktop ? "max-h-[calc(100dvh-3rem)] shadow-2xl sm:px-10 sm:py-8" : "mt-6 w-full shadow-sm"}`}
        style={isDesktop ? { width: "calc(100vw - 3rem)", maxWidth: "28rem" } : undefined}
      >
        <button
          type="button"
          aria-label="Cerrar modal"
          onClick={onClose}
          className="absolute right-3 top-3 rounded p-1 text-[#4A4A4A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#15803D]"
        >
          <X aria-hidden="true" size={20} />
        </button>
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-[#16A34A] text-white sm:size-20">
          <Check aria-hidden="true" className="size-10 sm:size-12" strokeWidth={2.5} />
        </div>
        <h2
          id="purchase-success-title"
          className="mt-5 break-words text-xl font-bold leading-tight text-[#15803D] sm:text-2xl"
        >
          {title}
        </h2>
        <p className="mt-3 break-words text-base text-[#202124] sm:text-lg">
          {description ?? `No. de compra: ${purchaseNumber}`}
        </p>
        <button
          ref={acceptButtonRef}
          type="button"
          onClick={onAccept}
          className="mt-7 h-11 w-full rounded-[5px] bg-[#15803D] px-6 font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#15803D] sm:w-auto sm:min-w-36"
        >
          Aceptar
        </button>
      </div>
  );

  if (isDesktop) {
    return createPortal(
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-6">
        {panel}
      </div>,
      document.body,
    );
  }

  return panel;
}
