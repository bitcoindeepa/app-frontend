const inFlight = new Map<string, { key: string; promise: Promise<unknown> }>();

/**
 * Runs `run` once for `key` while it is in flight: a call made meanwhile gets
 * the same answer. For calls several listeners fire at once, such as signing
 * in again when the Mini App shows (visibilitychange, focus, the gate). Once
 * it settles, the next call runs again (never a stale answer).
 */
export function sharedCall<T>(name: string, key: string, run: () => Promise<T>): Promise<T> {
  const held = inFlight.get(name);
  if (held?.key === key) return held.promise as Promise<T>;
  const promise = run().finally(() => {
    if (inFlight.get(name)?.promise === promise) inFlight.delete(name);
  });
  inFlight.set(name, { key, promise });
  return promise;
}

/** Tests: forget every shared call (src/test/setup.ts) */
export function resetSharedCalls(): void {
  inFlight.clear();
}
