/**
 * Browser GET cache + in-flight dedupe for navigation performance.
 * Fresh hits serve instantly; soft-expired entries enable stale-while-revalidate.
 * Do not cache sensitive credentials; prefer short TTLs for lists.
 */

type CacheEntry = {
  data: unknown;
  /** Soft TTL — after this, treat as stale but still usable. */
  expiresAt: number;
  /** Hard TTL — after this, drop the entry. */
  staleUntil: number;
};

const store = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();

/** How long past soft expiry we may still serve stale data. */
const STALE_WINDOW_MS = 5 * 60_000;

export function clientCacheGetFresh<T>(key: string): T | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  const now = Date.now();
  if (now > entry.staleUntil) {
    store.delete(key);
    return undefined;
  }
  if (now > entry.expiresAt) return undefined;
  return entry.data as T;
}

/** Fresh or soft-expired (stale-while-revalidate). */
export function clientCacheGet<T>(key: string): T | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.staleUntil) {
    store.delete(key);
    return undefined;
  }
  return entry.data as T;
}

export function clientCacheIsFresh(key: string): boolean {
  const entry = store.get(key);
  return !!entry && Date.now() <= entry.expiresAt;
}

export function clientCacheSet<T>(key: string, data: T, ttlMs: number): T {
  const now = Date.now();
  store.set(key, {
    data,
    expiresAt: now + ttlMs,
    staleUntil: now + ttlMs + STALE_WINDOW_MS,
  });
  return data;
}

export function clientCacheGetOrLoad<T>(
  key: string,
  loader: () => Promise<T>,
  ttlMs: number
): Promise<T> {
  const fresh = clientCacheGetFresh<T>(key);
  if (fresh !== undefined) return Promise.resolve(fresh);

  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const promise = loader()
    .then((data) => {
      clientCacheSet(key, data, ttlMs);
      inflight.delete(key);
      return data;
    })
    .catch((err) => {
      inflight.delete(key);
      throw err;
    });

  inflight.set(key, promise);
  return promise;
}

/** Clear everything (logout). */
export function clearClientCache() {
  store.clear();
  inflight.clear();
}

/**
 * Invalidate cache keys that start with any of the prefixes.
 * Prefer this over clearClientCache on mutations so unrelated pages stay warm.
 */
export function invalidateClientCache(prefixes: string | string[]) {
  const list = Array.isArray(prefixes) ? prefixes : [prefixes];
  for (const key of Array.from(store.keys())) {
    if (list.some((p) => key === p || key.startsWith(p))) {
      store.delete(key);
    }
  }
  for (const key of Array.from(inflight.keys())) {
    if (list.some((p) => key === p || key.startsWith(p))) {
      inflight.delete(key);
    }
  }
}

/** Guess which API prefixes a mutation URL should invalidate. */
export function mutationCachePrefixes(url: string): string[] {
  try {
    const path = url.startsWith("http") ? new URL(url).pathname : url.split("?")[0];
    const parts = path.split("/").filter(Boolean);
    // /api/employees/3 → /api/employees
    if (parts[0] === "api" && parts[1]) {
      const root = `/api/${parts[1]}`;
      const prefixes = [root];
      // Related aggregates often depend on these domains
      if (parts[1] === "employees") prefixes.push("/api/dashboard");
      if (parts[1] === "attendance") prefixes.push("/api/dashboard");
      if (parts[1] === "leaves") prefixes.push("/api/dashboard", "/api/leaves/");
      if (parts[1] === "candidates") prefixes.push("/api/candidates", "/api/technologies");
      if (parts[1] === "payroll" || parts[1] === "salaries") {
        prefixes.push("/api/payroll", "/api/salaries", "/api/dashboard");
      }
      if (parts[1] === "document-generator") {
        prefixes.push("/api/document-generator");
      }
      if (parts[1] === "assets") prefixes.push("/api/assets");
      if (parts[1] === "company-documents") prefixes.push("/api/company-documents");
      return prefixes;
    }
  } catch {
    /* fall through */
  }
  return ["/api/"];
}

/** Reference / picker data — safe short TTL. */
export const REF_CACHE_TTL_MS = 45_000;

/** List pages — warm soft-nav without going stale for too long. */
export const LIST_CACHE_TTL_MS = 25_000;

/** Dashboard stats — short TTL, per-session. */
export const DASHBOARD_CACHE_TTL_MS = 20_000;
