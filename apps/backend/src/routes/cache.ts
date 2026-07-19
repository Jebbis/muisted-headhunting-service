// Minimal in-memory TTL cache for expensive read computations (e.g. the leaderboard, which
// recomputes every guild's death metric). Keyed by a string; entries expire after ttlMs.
// Data only changes when ingestion runs, so a short TTL is safe and hugely reduces load.

interface Entry<T> {
  value: T;
  expiresAt: number;
}

const store = new Map<string, Entry<unknown>>();

// Return the cached value for `key`, or compute it with `fn`, cache it, and return it.
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && hit.expiresAt > now) return hit.value;
  const value = await fn();
  store.set(key, { value, expiresAt: now + ttlMs });
  return value;
}

// Drop all cache entries (call after an ingestion run so fresh data shows immediately).
export function clearCache(): void {
  store.clear();
}
