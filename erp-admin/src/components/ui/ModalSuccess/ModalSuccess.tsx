"use client";

import { Check } from "lucide-react";
import { Modal } from "../Modal";

interface ModalSuccessProps {
  isOpen: boolean;
  message: string;
  buttonText?: string;
  onAccept: () => void;
}

export default function ModalSuccess({
  isOpen,
  message,
  buttonText = "Aceptar",
  onAccept,
}: ModalSuccessProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onAccept}
      title="Confirmación"
      size="md"
      headerDivider={false}
      closeButtonClassName="rounded-full p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
    >
      <div className="flex flex-col items-center justify-center px-2 pb-2 pt-1 text-center">

        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 ring-8 ring-emerald-50/50">
          <Check size={32} strokeWidth={2.5} className="text-emerald-600" aria-hidden="true" />
        </div>

        <h3 className="mb-6 max-w-sm text-xl font-semibold leading-snug text-brand-text-oscuro">
          {message}
        </h3>

        <button
          type="button"
          onClick={onAccept}
          className="min-h-11 w-full rounded-lg bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-emerald-700 hover:shadow-md active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none"
        >
          {buttonText}
        </button>
      </div>
    </Modal>
  );
}
