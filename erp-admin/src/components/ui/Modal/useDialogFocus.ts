"use client";

import { useEffect, useRef, type RefObject } from "react";
import { attachDialogFocus } from "./dialog-focus";

export function useDialogFocus(ref: RefObject<HTMLElement | null>, isOpen: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!isOpen || !ref.current) return;
    return attachDialogFocus(ref.current, () => close.current());
  }, [ref, isOpen]);
}
