"use client";

import { useEffect, useRef } from "react";

export default function CheckoutErrorDialog({
  message,
  onAccept,
}: {
  message: string;
  onAccept: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const acceptRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    dialog.showModal();
    acceptRef.current?.focus();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="checkout-error-title"
      aria-describedby="checkout-error-message"
      onCancel={(event) => {
        event.preventDefault();
        onAccept();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-brand-border bg-white p-5 shadow-xl backdrop:bg-black/45 sm:p-6"
    >
      <h2 id="checkout-error-title" className="text-xl font-bold text-brand-text">Revisa tu pedido</h2>
      <p id="checkout-error-message" className="mt-3 text-sm leading-6 text-brand-text-muted">{message}</p>
      <button
        ref={acceptRef}
        type="button"
        onClick={onAccept}
        className="mt-6 w-full rounded-md bg-brand-primary px-5 py-3 text-sm font-semibold text-brand-text-claro hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
      >
        Aceptar
      </button>
    </dialog>
  );
}
