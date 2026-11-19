"use client";

import { CheckCircle2, X } from "lucide-react";
import { useEffect, useRef } from "react";

type RecoverySuccessModalProps = {
  isOpen: boolean;
  onClose: () => void;
};

export default function RecoverySuccessModal({ isOpen, onClose }: RecoverySuccessModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;

    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="recovery-success-title"
      className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-md rounded-2xl border-0 bg-brand-surface px-6 py-10 text-center font-heading text-brand-text-oscuro shadow-xl backdrop:bg-brand-text-oscuro/40 sm:px-10"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <button
        type="button"
        aria-label="Cerrar mensaje de éxito"
        onClick={onClose}
        className="absolute top-3 right-3 rounded-md p-2 text-brand-text-muted transition hover:bg-brand-surface-muted focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary/20"
      >
        <X className="size-5" aria-hidden="true" />
      </button>
      <CheckCircle2 className="mx-auto size-16 text-brand-success" aria-hidden="true" />
      <h2 id="recovery-success-title" className="mt-6 text-xl leading-8 font-semibold">
        ¡Contraseña actualizada con éxito!
      </h2>
    </dialog>
  );
}
