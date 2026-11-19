"use client";

import { useId, useRef } from "react";
import Image from "next/image";
import { isTopDialog } from "../Modal/dialog-focus";
import { useDialogFocus } from "../Modal/useDialogFocus";
import { SuccessModalProps } from "./Successmodal.types";

export function SuccessModal({
  isOpen,
  onClose,
  title,
  description,
  children,
  primaryActionLabel = "Aceptar",
  onPrimaryAction,
}: SuccessModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogFocus(dialogRef, isOpen, onClose);

  if (!isOpen) return null;

  const handlePrimary = () => {
    onPrimaryAction?.();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" onClick={(event) => {
      if (event.target === event.currentTarget && isTopDialog(dialogRef.current)) onClose();
    }}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-xl"
      >
        {/* TODO: confirma que el archivo quede exactamente en esta ruta,
            o ajusta el `src` si le pusiste otro nombre/carpeta dentro de public/. */}
        <Image
          src="/images/success-check.svg"
          alt=""
          width={256}
          height={94}
          className="mx-auto h-auto w-64"
        />

        <h2 id={titleId} className="mt-4 text-lg font-bold text-brand-primary">{title}</h2>
        <p className="mt-2 text-sm text-gray-600">{description}</p>

        {children && <div className="mt-4 text-left">{children}</div>}

        <button
          type="button"
          onClick={handlePrimary}
          className="mt-6 rounded-md bg-brand-primary px-8 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
        >
          {primaryActionLabel}
        </button>
      </div>
    </div>
  );
}
