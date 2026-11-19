"use client";

import { useCallback, useEffect, useRef } from "react";

/** Owns local object URLs; preview retirement happens after the new state commits. */
export function useOwnedObjectUrls(previewUrls: readonly (string | null | undefined)[]) {
  const ownedUrls = useRef(new Set<string>());
  const temporaryUrls = useRef(new Set<string>());
  const mounted = useRef(true);

  const releaseObjectURL = useCallback((url: string) => {
    if (ownedUrls.current.delete(url)) {
      temporaryUrls.current.delete(url);
      URL.revokeObjectURL(url);
    }
  }, []);

  const createObjectURL = useCallback((blob: Blob): string => {
    if (!mounted.current) {
      throw new Error("Cannot create an object URL after unmount.");
    }
    const url = URL.createObjectURL(blob);
    ownedUrls.current.add(url);
    return url;
  }, []);

  // Dimension readers keep their URL until they finish or their owner unmounts.
  const createTemporaryObjectURL = useCallback((blob: Blob): string => {
    const url = createObjectURL(blob);
    temporaryUrls.current.add(url);
    return url;
  }, [createObjectURL]);

  useEffect(() => {
    const urls = ownedUrls.current;
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const url of urls) releaseObjectURL(url);
    };
  }, [releaseObjectURL]);

  useEffect(() => {
    const visibleUrls = new Set(previewUrls);
    for (const url of ownedUrls.current) {
      if (!visibleUrls.has(url) && !temporaryUrls.current.has(url)) {
        releaseObjectURL(url);
      }
    }
  }, [previewUrls, releaseObjectURL]);

  return { createObjectURL, createTemporaryObjectURL, releaseObjectURL };
}
