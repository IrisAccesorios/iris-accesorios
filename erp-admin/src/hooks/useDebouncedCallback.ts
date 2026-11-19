"use client";

import { useCallback, useEffect, useRef } from "react";

/** Schedules the supplied callback; rescheduling or cleanup cancels pending work. */
export function useDebouncedCallback() {
  const pending = useRef<{ id: ReturnType<typeof setTimeout> } | null>(null);

  const debounce = useCallback((callback: () => void, delay: number) => {
    if (pending.current) clearTimeout(pending.current.id);

    // Keep the callback captured by this schedule, matching an effect's timeout.
    const task = {
      id: setTimeout(() => {
        if (pending.current !== task) return;
        pending.current = null;
        callback();
      }, delay),
    };
    pending.current = task;

    // An older effect's cleanup must never cancel a newer schedule.
    return () => {
      if (pending.current !== task) return;
      clearTimeout(task.id);
      pending.current = null;
    };
  }, []);

  useEffect(() => () => {
    if (pending.current) {
      clearTimeout(pending.current.id);
      pending.current = null;
    }
  }, []);

  return debounce;
}
