"use client";

import { Loader2 } from "lucide-react";
import { useId, useLayoutEffect, useRef } from "react";

type ConfirmDialogVariant = "danger" | "primary";

type ConfirmDialogProps = {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  variant?: ConfirmDialogVariant;
  isLoading?: boolean;
  returnFocusTo?: HTMLElement | null;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancelar",
  variant = "primary",
  isLoading = false,
  returnFocusTo,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;

    const trigger = returnFocusTo ?? document.activeElement;
    const scrollRoot = document.documentElement;
    const previousOverflow = scrollRoot.style.overflow;
    dialog.showModal();
    scrollRoot.style.overflow = "hidden";
    cancelRef.current?.focus();

    return () => {
      dialog.close();
      scrollRoot.style.overflow = previousOverflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, [isOpen, returnFocusTo]);

  if (!isOpen) {
    return null;
  }

  const confirmClassName =
    variant === "danger"
      ? "bg-brand-primary text-brand-text-claro hover:brightness-90"
      : "bg-[#003791] text-white hover:bg-[#005BFF]";

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        if (!isLoading) onCancel();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        if (isLoading) {
          event.preventDefault();
          return;
        }
        const first = cancelRef.current;
        const last = confirmRef.current;
        if (event.shiftKey ? event.target === first : event.target === last) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[#D9E2EC] bg-white p-5 shadow-[0_24px_70px_rgba(17,17,17,0.22)] backdrop:bg-[#111111]/45 backdrop:backdrop-blur-sm sm:p-6"
    >
      <h2 id={titleId} className="text-xl font-extrabold text-[#111111]">{title}</h2>
      <p id={descriptionId} className="mt-3 text-sm leading-6 text-slate-600">{description}</p>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          disabled={isLoading}
          className="inline-flex h-11 items-center justify-center rounded-xl border border-brand-border bg-white px-4 text-sm font-bold text-brand-text transition hover:bg-brand-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {cancelLabel}
        </button>
        <button
          ref={confirmRef}
          type="button"
          onClick={onConfirm}
          disabled={isLoading}
          className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold shadow-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed disabled:opacity-70 ${confirmClassName}`}
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : null}
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
