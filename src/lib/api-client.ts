import {
  clientCacheGet,
  clientCacheGetFresh,
  clientCacheGetOrLoad,
  clientCacheIsFresh,
  clearClientCache,
  invalidateClientCache,
  mutationCachePrefixes,
} from "@/lib/client-cache";

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status = 400, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

export type FetchJsonOptions = RequestInit & {
  /** Cache successful GETs in the browser for this many ms (dedupes navigations). */
  cacheTtlMs?: number;
  /**
   * When true (default if cacheTtlMs set), return soft-expired cache immediately
   * and refresh in the background.
   */
  staleWhileRevalidate?: boolean;
};

async function fetchJsonOnce<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    credentials: "include",
    headers: {
      ...(options?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...options?.headers,
    },
  });

  let json: { success?: boolean; data?: T; error?: string; details?: unknown } = {};
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    json = await res.json();
  }

  if (!res.ok || json.success === false) {
    throw new ApiError(json.error || "Request failed", res.status, json.details);
  }

  return json.data as T;
}

/** Synchronous peek at cached GET data (fresh or soft-stale). */
export function peekCachedJson<T>(url: string): T | undefined {
  return clientCacheGet<T>(url);
}

export function hasFreshCachedJson(url: string): boolean {
  return clientCacheIsFresh(url);
}

export async function fetchJson<T>(url: string, options?: FetchJsonOptions): Promise<T> {
  const { cacheTtlMs, staleWhileRevalidate, ...init } = options || {};
  const method = (init.method || "GET").toUpperCase();

  if (method === "GET" && cacheTtlMs && cacheTtlMs > 0) {
    const fresh = clientCacheGetFresh<T>(url);
    if (fresh !== undefined) return fresh;

    const allowSwr = staleWhileRevalidate !== false;
    const stale = allowSwr ? clientCacheGet<T>(url) : undefined;
    if (stale !== undefined) {
      void clientCacheGetOrLoad(url, () => fetchJsonOnce<T>(url, init), cacheTtlMs).catch(
        () => undefined
      );
      return stale;
    }

    return clientCacheGetOrLoad(url, () => fetchJsonOnce<T>(url, init), cacheTtlMs);
  }

  const data = await fetchJsonOnce<T>(url, init);

  // Mutations invalidate related prefixes only (keep other pages warm).
  if (method !== "GET") {
    invalidateClientCache(mutationCachePrefixes(url));
  }

  return data;
}

export async function fetchBlob(url: string, options?: RequestInit) {
  const res = await fetch(url, { ...options, credentials: "include" });
  if (!res.ok) {
    throw new ApiError("Download failed", res.status);
  }
  return res.blob();
}

export { clearClientCache, invalidateClientCache };
