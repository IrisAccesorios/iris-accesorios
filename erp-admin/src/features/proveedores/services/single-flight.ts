export function singleFlight<TArgs extends unknown[], TResult>(request: (...args: TArgs) => Promise<TResult>) {
  let inFlight: Promise<TResult> | null = null;
  return (...args: TArgs): Promise<TResult> => {
    if (inFlight) return inFlight;
    inFlight = request(...args).finally(() => { inFlight = null; });
    return inFlight;
  };
}
