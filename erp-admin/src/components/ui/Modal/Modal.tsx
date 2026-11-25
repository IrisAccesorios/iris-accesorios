"use client";

import { useId, useRef } from "react";
import { X } from "lucide-react";
import { isTopDialog } from "./dialog-focus";
import { useDialogFocus } from "./useDialogFocus";
import { ModalProps } from "./Modal.types";

const SIZE_CLASSES: Record<NonNullable<ModalProps["size"]>, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-xl",
  xl: "max-w-2xl",
  "2xl": "max-w-3xl",
};

export function Modal({
  isOpen,
  onClose,
  title,
  titleIcon,
  fields,
  footer,
  children,
  size = "xl",
  headerDivider = true,
  closeButtonClassName,
  dismissible = true,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogFocus(dialogRef, isOpen, () => {
    if (dismissible) onClose();
  });

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
      onPointerDown={(event) => {
        if (!dismissible && event.target === event.currentTarget) event.preventDefault();
      }}
      onClick={(event) => {
        if (dismissible && event.target === event.currentTarget && isTopDialog(dialogRef.current)) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        className={`max-h-[calc(100dvh-2rem)] w-full overflow-y-auto ${SIZE_CLASSES[size]} rounded-2xl bg-white p-4 shadow-xl sm:p-6`}
      >
        <div className={`mb-2 flex items-center pb-4 ${titleIcon ? "flex-col gap-3 text-center" : "justify-between"} ${headerDivider ? (titleIcon ? "border-b border-gray-200" : "border-b border-gray-300") : ""}`}>
          {titleIcon}
          <h2 id={titleId} className={titleIcon ? "text-xl font-semibold text-brand-text-oscuro sm:text-2xl" : "pr-3 text-lg font-bold text-gray-900 sm:text-xl"}>
            {title}
          </h2>
          {dismissible && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className={closeButtonClassName ?? "text-red-500 transition-colors hover:text-red-600"}
            >
              <X size={22} />
            </button>
          )}
        </div>

        <div>
          {children
            ? children
            : fields?.map((field, index) => (
                <div
                  key={field.label}
                  className={`py-4 ${index < fields.length - 1 ? "border-b border-gray-300" : "pb-0"}`}
                >
                  <p className="text-base font-semibold text-gray-900">{field.label}</p>
                  <p className="mt-1 text-base text-gray-500">{field.value}</p>
                </div>
              ))}
        </div>

        {footer && <div className="mt-6 flex w-full items-center gap-3">{footer}</div>}
      </div>
    </div>
  );
}
