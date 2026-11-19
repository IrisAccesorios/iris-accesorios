export function createPublicationGate() {
  let active = false;
  return async <T>(work: () => Promise<T>): Promise<T | null> => {
    if (active) return null;
    active = true;
    try {
      return await work();
    } finally {
      active = false;
    }
  };
}
