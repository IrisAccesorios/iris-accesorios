"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

interface DismissibleLayerOptions {
  enabled: boolean;
  refs: readonly RefObject<HTMLElement | null>[];
  onDismiss: () => void;
  escapeKey?: boolean;
}

/** Pointerdown outside owned refs and optional Escape; no focus or overlay policy. */
export function useDismissibleLayer({ enabled, refs, onDismiss, escapeKey = true }: DismissibleLayerOptions): void {
  const current = useRef({ refs, onDismiss });
  useLayoutEffect(() => { current.current = { refs, onDismiss }; }, [refs, onDismiss]);

  useEffect(() => {
    if (!enabled) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!current.current.refs.some(ref => ref.current?.contains(target))) {
        current.current.onDismiss();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") current.current.onDismiss();
    };
    document.addEventListener("pointerdown", onPointerDown);
    if (escapeKey) document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      if (escapeKey) document.removeEventListener("keydown", onKeyDown);
    };
  }, [enabled, escapeKey]);
}
