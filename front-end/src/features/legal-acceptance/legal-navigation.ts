const DRAFT_TTL_MS = 15 * 60 * 1_000;

export const LEGAL_RETURN_PATHS = {
  checkout: "/checkout",
  "checkout-buy-now": "/checkout?source=buy-now",
  registro: "/registro",
} as const;

export type LegalReturn = keyof typeof LEGAL_RETURN_PATHS;

// The draft belongs to the current page session and is consumed on return.
export function createLegalDraft<T>() {
  let pending: { origin: LegalReturn; value: T; timeout: ReturnType<typeof setTimeout> } | undefined;

  function clear() {
    if (pending) clearTimeout(pending.timeout);
    pending = undefined;
  }

  return {
    save(origin: LegalReturn, value: T) {
      clear();
      pending = { origin, value, timeout: setTimeout(clear, DRAFT_TTL_MS) };
    },
    take(origin: LegalReturn) {
      if (pending?.origin !== origin) return undefined;
      const { value } = pending;
      clear();
      return value;
    },
  };
}

export function getLegalReturnPath(origin: string | null) {
  return origin && Object.hasOwn(LEGAL_RETURN_PATHS, origin)
    ? LEGAL_RETURN_PATHS[origin as LegalReturn]
    : undefined;
}
